defmodule Kingdombot.Status do
  @moduledoc """
  In-memory runtime status shared by the health endpoint, status page, and
  Discord commands.
  """

  use GenServer

  @type discord_state :: :disabled | :connecting | :connected | :disconnected

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: __MODULE__)
  end

  @doc """
  Returns a snapshot of service and Discord gateway status.
  """
  @spec summary() :: map()
  def summary do
    GenServer.call(__MODULE__, :summary)
  end

  @doc false
  def set_discord_ready(info) when is_map(info) do
    GenServer.cast(__MODULE__, {:discord_ready, info})
  end

  @doc false
  def set_discord_state(state) when state in [:connecting, :connected, :disconnected] do
    GenServer.cast(__MODULE__, {:discord_state, state})
  end

  @impl true
  def init(_opts) do
    bot_enabled = Application.get_env(:kingdombot, :start_discord_bot, false)

    state = %{
      started_at: DateTime.utc_now(),
      discord: %{
        state: if(bot_enabled, do: :connecting, else: :disabled),
        username: nil,
        guilds: 0
      }
    }

    {:ok, state}
  end

  @impl true
  def handle_call(:summary, _from, state) do
    now = DateTime.utc_now()

    summary = %{
      status: "ok",
      service: "kingdombot",
      version: Kingdombot.version(),
      uptime_seconds: DateTime.diff(now, state.started_at, :second),
      started_at: DateTime.to_iso8601(state.started_at),
      discord: Map.put(state.discord, :bot_enabled, bot_enabled?()),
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

    {:noreply, %{state | discord: discord}}
  end

  def handle_cast({:discord_state, new_state}, state) do
    {:noreply, %{state | discord: Map.put(state.discord, :state, new_state)}}
  end

  defp bot_enabled?, do: Application.get_env(:kingdombot, :start_discord_bot, false)

  defp configured?(value), do: is_binary(value) and value != ""
end
