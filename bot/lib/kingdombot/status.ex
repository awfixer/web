defmodule Kingdombot.Status do
  @moduledoc """
  Runtime status shared by the health endpoint, status page, and Discord
  commands.

  The Discord gateway runs on the machine holding the Upstash Redis leader
  lease. Followers poll the leader's shared gateway status from Redis (with a
  local cache so `/health` never blocks on Redis) and merge it into summaries.
  """

  use GenServer

  alias Kingdombot.Redis

  @type discord_state :: :disabled | :connecting | :connected | :disconnected

  @shared_key "kingdombot:gateway:status"
  @shared_ttl_seconds 15
  @poll_ms 2_000
  @shared_fresh_ms 15_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))
  end

  @doc """
  Returns a snapshot of service and Discord gateway status.
  """
  @spec summary(GenServer.server()) :: map()
  def summary(server \\ __MODULE__) do
    GenServer.call(server, :summary)
  end

  @doc false
  def set_discord_ready(info, server \\ __MODULE__) when is_map(info) do
    cast(server, {:discord_ready, info})
  end

  @doc false
  def set_gateway_role(role, server \\ __MODULE__)
      when role in [:leader, :follower, :standalone] do
    cast(server, {:gateway_role, role})
  end

  @doc false
  def refresh_shared_status(server \\ __MODULE__) do
    cast(server, :refresh_shared_status)
  end

  defp cast(server, message) do
    case GenServer.whereis(server) do
      nil -> :ok
      pid -> GenServer.cast(pid, message)
    end
  end

  @impl true
  def init(opts) do
    bot_enabled =
      Keyword.get(opts, :bot_enabled, Application.get_env(:kingdombot, :start_discord_bot, false))

    shared = Keyword.get(opts, :redis, Redis.conn())
    redis_module = Keyword.get(opts, :redis_module, Redis)

    role = if shared, do: :follower, else: :standalone

    discord_state =
      cond do
        not bot_enabled -> :disabled
        shared -> :disconnected
        true -> :connecting
      end

    state = %{
      started_at: DateTime.utc_now(),
      role: role,
      bot_enabled: bot_enabled,
      redis: shared,
      redis_module: redis_module,
      shared_key: Keyword.get(opts, :shared_key, @shared_key),
      shared_status: nil,
      shared_at: nil,
      poll_in_flight: false,
      discord: %{
        state: discord_state,
        username: nil,
        guilds: 0
      }
    }

    if bot_enabled and shared do
      Process.send_after(self(), :poll_shared, 0)
    end

    {:ok, state}
  end

  @impl true
  def handle_call(:summary, _from, state) do
    now = DateTime.utc_now()
    discord = effective_discord(state)

    summary = %{
      status: "ok",
      service: "kingdombot",
      version: Kingdombot.version(),
      uptime_seconds: DateTime.diff(now, state.started_at, :second),
      started_at: DateTime.to_iso8601(state.started_at),
      discord: Map.put(discord, :bot_enabled, state.bot_enabled),
      guild_configured: configured?(Application.get_env(:kingdombot, :discord_guild_id)),
      interactions_configured: configured?(Application.get_env(:kingdombot, :discord_public_key)),
      triggers_count: Kingdombot.Discord.Triggers.count(),
      sticky_roles_count: Kingdombot.Discord.RoleKeeper.count()
    }

    {:reply, summary, state}
  end

  @impl true
  def handle_cast({:discord_ready, info}, state) do
    discord =
      state.discord
      |> Map.put(:state, :connected)
      |> Map.put(:username, Map.get(info, :username))
      |> Map.put(:guilds, Map.get(info, :guilds, 0))

    state = %{state | discord: discord}
    publish_shared(state)
    {:noreply, state}
  end

  def handle_cast({:gateway_role, :leader}, state) do
    state = %{
      state
      | role: :leader,
        discord: %{state: :connecting, username: nil, guilds: 0}
    }

    publish_shared(state)
    {:noreply, state}
  end

  def handle_cast({:gateway_role, :follower}, state) do
    state = %{
      state
      | role: :follower,
        shared_status: nil,
        shared_at: nil,
        discord: %{state: :disconnected, username: nil, guilds: 0}
    }

    {:noreply, state}
  end

  def handle_cast({:gateway_role, :standalone}, state) do
    {:noreply, %{state | role: :standalone}}
  end

  def handle_cast(:refresh_shared_status, state) do
    publish_shared(state)
    {:noreply, state}
  end

  @impl true
  def handle_info(:poll_shared, state) do
    if state.redis != nil and state.bot_enabled do
      Process.send_after(self(), :poll_shared, @poll_ms)
    end

    if state.redis != nil and state.bot_enabled and not state.poll_in_flight do
      parent = self()
      redis = state.redis
      redis_module = state.redis_module
      key = state.shared_key

      spawn(fn ->
        result = redis_module.get_json(redis, key)
        send(parent, {:shared_status, result})
      end)

      {:noreply, %{state | poll_in_flight: true}}
    else
      {:noreply, state}
    end
  end

  def handle_info({:shared_status, {:ok, status}}, state) when is_map(status) do
    {:noreply,
     %{
       state
       | shared_status: status,
         shared_at: System.monotonic_time(:millisecond),
         poll_in_flight: false
     }}
  end

  def handle_info({:shared_status, _result}, state) do
    {:noreply, %{state | shared_status: nil, shared_at: nil, poll_in_flight: false}}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp effective_discord(%{role: :follower} = state) do
    if fresh_shared_status?(state) do
      status = state.shared_status

      %{
        state: parse_state(Map.get(status, "state")),
        username: Map.get(status, "username"),
        guilds: Map.get(status, "guilds", 0)
      }
      |> case do
        %{state: nil} = fallback -> Map.put(fallback, :state, state.discord.state)
        shared -> shared
      end
    else
      state.discord
    end
  end

  defp effective_discord(state), do: state.discord

  defp fresh_shared_status?(%{shared_status: status, shared_at: at})
       when is_map(status) and is_integer(at) do
    System.monotonic_time(:millisecond) - at <= @shared_fresh_ms
  end

  defp fresh_shared_status?(_state), do: false

  defp parse_state("connected"), do: :connected
  defp parse_state("connecting"), do: :connecting
  defp parse_state("disconnected"), do: :disconnected
  defp parse_state("disabled"), do: :disabled
  defp parse_state(_other), do: nil

  defp publish_shared(%{role: :leader, redis: redis} = state) when not is_nil(redis) do
    payload = %{
      "state" => Atom.to_string(state.discord.state),
      "username" => state.discord.username,
      "guilds" => state.discord.guilds
    }

    redis_module = state.redis_module
    key = state.shared_key

    spawn(fn ->
      redis_module.set_json(redis, key, payload, @shared_ttl_seconds)
    end)

    :ok
  end

  defp publish_shared(_state), do: :ok

  defp configured?(value), do: is_binary(value) and value != ""
end
