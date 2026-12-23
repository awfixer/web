defmodule Kingdombot.Discord.Presence do
  @moduledoc """
  Sets Kingdombot's gateway presence to Do Not Disturb while watching "You".

  Nostrum 0.10.4's public `update_status/4` still sends Discord's legacy `game`
  field. This module sends the current gateway Presence Update payload with an
  `activities` array through the active Nostrum shard session so Discord renders
  "Watching You" with a DND status.
  """

  require Logger

  @status "dnd"
  @activity %{"name" => "You", "type" => 3}

  @doc """
  Sends the default presence update to every connected Discord shard.
  """
  @spec set_default() :: :ok
  def set_default do
    case session_pids() do
      [] ->
        Logger.warning("No connected Discord shard; skipping presence update")

        Kingdombot.Sentry.count("discord.presence.updates", %{outcome: "no_shard"})

      pids ->
        payload = default_presence_payload()

        Kingdombot.Sentry.span(
          "discord.presence.update",
          %{"discord.shard_count" => length(pids)},
          fn ->
            Enum.each(pids, fn pid ->
              # Only the :connected session state accepts casts; a cast into
              # a reconnecting session raises function_clause and kills it.
              if connected_session?(pid) do
                :gen_statem.cast(pid, {:status_update, payload})
              end
            end)
          end
        )

        Kingdombot.Sentry.count("discord.presence.updates", %{outcome: "sent"})
    end

    :ok
  end

  defp connected_session?(pid) do
    # Nostrum's session is a :gen_statem in :state_functions callback mode, so
    # :sys.get_state/1 returns {state_name, %Nostrum.Struct.WSState{}}.
    case :sys.get_state(pid) do
      {:connected, _state} -> true
      _other -> false
    end
  rescue
    _ -> false
  catch
    _, _ -> false
  end

  @doc false
  @spec default_presence_payload() :: iodata()
  def default_presence_payload do
    presence_payload(@status, [@activity])
  end

  @doc false
  @spec presence_payload(String.t(), [map()]) :: iodata()
  def presence_payload(status, activities) do
    %{
      "op" => 3,
      "d" => %{
        "since" => nil,
        "activities" => activities,
        "status" => status,
        "afk" => false
      }
    }
    |> :erlang.term_to_iovec()
  end

  defp session_pids do
    case Process.whereis(Nostrum.Shard.Supervisor) do
      nil ->
        []

      _supervisor ->
        DynamicSupervisor.which_children(Nostrum.Shard.Supervisor)
        |> Enum.flat_map(fn
          {_id, pid, _type, _modules} when is_pid(pid) -> session_pids_in_shard(pid)
          _other -> []
        end)
    end
  end

  defp session_pids_in_shard(shard_pid) do
    shard_pid
    |> Supervisor.which_children()
    |> Enum.flat_map(fn
      {Nostrum.Shard.Session, pid, _type, _modules} when is_pid(pid) -> [pid]
      _other -> []
    end)
  catch
    _, _ -> []
  end
end
