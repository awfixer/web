defmodule Kingdombot.Discord.Gateway do
  @moduledoc """
  Starts and stops the Nostrum gateway connection plus its consumer.

  Only the machine holding the Redis gateway lease calls `start/0`, keeping
  exactly one Discord gateway session across the three Fly Machines.
  """

  require Logger

  @spec start() :: :ok | {:error, term()}
  def start do
    with {:ok, _apps} <- Application.ensure_all_started(:nostrum),
         :ok <- start_consumer() do
      :ok
    else
      {:error, reason} -> {:error, reason}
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
    case Process.whereis(Kingdombot.Discord.GatewaySupervisor) do
      nil ->
        stop_nostrum()

      supervisor ->
        supervisor
        |> DynamicSupervisor.which_children()
        |> Enum.each(fn
          {_id, pid, _type, _modules} when is_pid(pid) ->
            DynamicSupervisor.terminate_child(supervisor, pid)

          _other ->
            :ok
        end)

        stop_nostrum()
    end

    :ok
  end

  defp stop_nostrum do
    case Application.stop(:nostrum) do
      :ok ->
        :ok

      {:error, {:not_started, _app}} ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not stop Nostrum cleanly: #{inspect(reason)}")
        :ok
    end
  end
end
