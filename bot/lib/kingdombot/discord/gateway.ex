defmodule Kingdombot.Discord.Gateway do
  @moduledoc """
  Starts and stops the Nostrum gateway shard connection plus its consumer.

  Only the machine holding the Redis gateway lease calls `start/0`, keeping
  exactly one Discord gateway session across the three Fly Machines. The
  Nostrum REST runtime still runs on every machine (started by
  `Kingdombot.Discord.Runtime` with `num_shards: :manual`), so followers can
  answer slash commands and make Discord REST calls without a gateway shard.
  """

  require Logger

  @spec start() :: :ok | {:error, term()}
  def start do
    with {:ok, _apps} <- Application.ensure_all_started(:nostrum),
         :ok <- connect_shards(),
         :ok <- start_consumer() do
      :ok
    else
      {:error, reason} -> {:error, reason}
    end
  end

  defp connect_shards do
    case Process.whereis(Nostrum.Shard.Supervisor) do
      nil ->
        {:error, :shard_supervisor_not_started}

      _supervisor ->
        {_url, shard_count} = Nostrum.Util.gateway()
        total = max(shard_count, 1)

        Enum.reduce_while(0..(total - 1), :ok, fn shard_num, _acc ->
          case Nostrum.Shard.Supervisor.connect(shard_num, total) do
            {:ok, _pid} ->
              {:cont, :ok}

            {:error, {:already_started, _pid}} ->
              {:cont, :ok}

            {:error, reason} ->
              {:halt, {:error, reason}}
          end
        end)
    end
  end

  defp start_consumer do
    case Process.whereis(Kingdombot.Discord.GatewaySupervisor) do
      nil ->
        {:error, :gateway_supervisor_not_started}

      supervisor ->
        case DynamicSupervisor.start_child(supervisor, {Kingdombot.Discord.Consumer, []}) do
          {:ok, _pid} -> :ok
          {:error, {:already_started, _pid}} -> :ok
          {:error, reason} -> {:error, reason}
        end
    end
  end

  @spec stop() :: :ok
  def stop do
    stop_consumer()
    stop_shards()
    :ok
  end

  defp stop_consumer do
    case Process.whereis(Kingdombot.Discord.GatewaySupervisor) do
      nil ->
        :ok

      supervisor ->
        supervisor
        |> DynamicSupervisor.which_children()
        |> Enum.each(fn
          {_id, pid, _type, _modules} when is_pid(pid) ->
            DynamicSupervisor.terminate_child(supervisor, pid)

          _other ->
            :ok
        end)
    end
  end

  # Disconnect the gateway shard(s) while leaving the Nostrum REST runtime
  # alive on this machine so follower/failover HTTP interactions keep working.
  defp stop_shards do
    case Process.whereis(Nostrum.Shard.Supervisor) do
      nil ->
        :ok

      supervisor ->
        try do
          supervisor
          |> DynamicSupervisor.which_children()
          |> Enum.each(fn
            {_id, pid, _type, _modules} when is_pid(pid) ->
              DynamicSupervisor.terminate_child(supervisor, pid)

            _other ->
              :ok
          end)
        rescue
          exception ->
            Logger.warning(
              "Could not stop Nostrum shards cleanly: #{Exception.message(exception)}"
            )

            :ok
        catch
          kind, reason ->
            Logger.warning("Could not stop Nostrum shards cleanly: #{inspect({kind, reason})}")
            :ok
        end
    end

    :ok
  end
end
