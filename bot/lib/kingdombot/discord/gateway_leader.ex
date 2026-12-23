defmodule Kingdombot.Discord.GatewayLeader do
  @moduledoc """
  Coordinates the single Discord gateway connection across all Fly Machines.

  Every machine runs the Phoenix app and handles HTTP interactions, but only
  the holder of the short-lived Upstash Redis lease starts Nostrum. The lease is
  renewed atomically; if renewal fails or the lease expires the local gateway
  stops immediately so two machines can never process gateway events at once.
  During a rolling deploy the outgoing machine releases the lease on shutdown
  and a surviving/new machine acquires it, while the other machines continue
  serving HTTP interactions.
  """

  use GenServer

  require Logger

  alias Kingdombot.Redis

  @default_lease_key "kingdombot:gateway:leader"
  @default_ttl_ms 10_000
  @default_renew_ms 2_500

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))
  end

  @doc "Returns whether this node currently owns the gateway lease."
  @spec leader?(GenServer.server()) :: boolean()
  def leader?(server \\ __MODULE__) do
    GenServer.call(server, :leader?)
  end

  @impl true
  def init(opts) do
    Process.flag(:trap_exit, true)
    redis_module = Keyword.get(opts, :redis_module, Redis)
    redis = Keyword.get(opts, :redis, Redis.conn())

    state = %{
      redis_module: redis_module,
      redis: redis,
      standalone?: is_nil(redis),
      gateway: Keyword.get(opts, :gateway, Kingdombot.Discord.Gateway),
      status: Keyword.get(opts, :status, Kingdombot.Status),
      lease_key: Keyword.get(opts, :lease_key, @default_lease_key),
      ttl_ms: Keyword.get(opts, :ttl_ms, @default_ttl_ms),
      renew_ms: Keyword.get(opts, :renew_ms, @default_renew_ms),
      machine_id: Keyword.get(opts, :machine_id, machine_id()),
      leader?: false,
      tick_timer: nil
    }

    send(self(), :tick)
    {:ok, state}
  end

  @impl true
  def handle_call(:leader?, _from, state) do
    {:reply, state.leader?, state}
  end

  @impl true
  def handle_info(:tick, state) do
    state = %{state | tick_timer: nil}

    state =
      if state.leader? do
        renew_or_step_down(state)
      else
        try_acquire(state)
      end

    {:noreply, state}
  end

  def handle_info({:EXIT, _pid, _reason}, state), do: {:noreply, state}

  def handle_info(_message, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, state) do
    if state.leader? do
      gateway_stop(state)
      set_status_role(state, :follower)
    end

    if not state.standalone? and state.leader? do
      _ = state.redis_module.release_lease(state.redis, state.lease_key, state.machine_id)
    end

    :ok
  end

  defp renew_or_step_down(%{standalone?: true} = state) do
    if state.leader? do
      refresh_status(state)
      state
    else
      become_leader(state)
    end
  end

  defp renew_or_step_down(state) do
    case state.redis_module.renew_lease(
           state.redis,
           state.lease_key,
           state.machine_id,
           state.ttl_ms
         ) do
      {:ok, true} ->
        refresh_status(state)
        schedule_tick(state, state.renew_ms)

      {:ok, false} ->
        Logger.warning("Lost Discord gateway leader lease; stepping down")
        step_down(state)

      {:error, reason} ->
        Logger.warning(
          "Could not renew Discord gateway leader lease (#{inspect(reason)}); stepping down to avoid a split gateway"
        )

        step_down(state)
    end
  end

  defp try_acquire(%{standalone?: true} = state), do: become_leader(state)

  defp try_acquire(state) do
    case state.redis_module.acquire_lease(
           state.redis,
           state.lease_key,
           state.machine_id,
           state.ttl_ms
         ) do
      {:ok, true} ->
        become_leader(state)

      {:ok, false} ->
        schedule_tick(state, state.renew_ms)

      {:error, reason} ->
        Logger.debug("Gateway leader acquire failed: #{inspect(reason)}")
        schedule_tick(state, state.renew_ms)
    end
  end

  defp become_leader(state) do
    case gateway_start(state) do
      :ok ->
        Logger.info("Acquired Discord gateway leader lease",
          discord_machine_id: state.machine_id
        )

        set_status_role(state, :leader)
        state = %{state | leader?: true}
        schedule_tick(state, state.renew_ms)

      {:error, reason} ->
        Logger.warning(
          "Could not start Discord gateway after acquiring lease: #{inspect(reason)}"
        )

        release_lease(state)
        schedule_tick(state, state.renew_ms)
    end
  end

  defp step_down(state) do
    gateway_stop(state)
    set_status_role(state, :follower)
    release_lease(state)
    state = %{state | leader?: false}
    schedule_tick(state, state.renew_ms)
  end

  defp gateway_start(%{gateway: gateway}) when is_atom(gateway), do: gateway.start()
  defp gateway_start(%{gateway: %{start: fun}}), do: fun.()

  defp gateway_stop(%{gateway: gateway}) when is_atom(gateway), do: gateway.stop()
  defp gateway_stop(%{gateway: %{stop: fun}}), do: fun.()

  defp set_status_role(%{status: status}, role) when is_atom(status),
    do: status.set_gateway_role(role)

  defp set_status_role(%{status: %{set_gateway_role: fun}}, role), do: fun.(role)

  defp refresh_status(%{status: status}) when is_atom(status),
    do: status.refresh_shared_status()

  defp refresh_status(%{status: %{refresh_shared_status: fun}}), do: fun.()

  defp release_lease(%{standalone?: true}), do: :ok

  defp release_lease(state) do
    _ = state.redis_module.release_lease(state.redis, state.lease_key, state.machine_id)
    :ok
  end

  defp schedule_tick(state, delay_ms) do
    timer = Process.send_after(self(), :tick, delay_ms)
    %{state | tick_timer: timer}
  end

  defp machine_id do
    System.get_env("FLY_MACHINE_ID") ||
      System.get_env("FLY_ALLOC_ID") ||
      "local-" <> Base.encode16(:crypto.strong_rand_bytes(6), case: :lower)
  end
end
