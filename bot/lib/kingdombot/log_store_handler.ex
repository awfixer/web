defmodule Kingdombot.LogStore.Handler do
  @moduledoc """
  Erlang `:logger` handler that mirrors application logs to `Kingdombot.LogStore`
  while stdout/Better Stack handlers continue receiving the same events.
  """

  @behaviour :logger_handler

  alias Kingdombot.LogStore
  alias Kingdombot.Telemetry.Payload

  @excluded_domains [:kingdombot_log_store, :sentry]
  @sensitive_key ~r/(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i

  @impl true
  def adding_handler(config), do: {:ok, config}

  @impl true
  def changing_config(_set_or_update, _old_config, new_config), do: {:ok, new_config}

  @impl true
  def removing_handler(_config), do: :ok

  @impl true
  def log(%{level: level, msg: msg, meta: meta}, _handler_config) do
    meta = meta || %{}
    domain = Map.get(meta, :domain, [])

    unless Enum.any?(@excluded_domains, &(&1 in domain)) do
      try do
        timestamp_us =
          case Map.get(meta, :time) do
            time when is_integer(time) -> time
            _other -> System.system_time(:microsecond)
          end

        fields =
          meta
          |> Map.drop([:time, :gl, :domain, :mfa, :file, :line, :function, :module, :pid])
          |> Payload.normalize_attributes()
          |> Map.put_new("trace_id", Map.get(meta, :trace_id))
          |> Map.put_new("span_id", Map.get(meta, :span_id))
          |> Enum.reject(fn {key, value} ->
            is_nil(value) or Regex.match?(@sensitive_key, to_string(key))
          end)
          |> Map.new()

        LogStore.record(level, message(msg), fields, timestamp_us)
      rescue
        _exception -> :ok
      catch
        _kind, _reason -> :ok
      end
    end

    :ok
  end

  defp message({:string, chardata}), do: IO.chardata_to_string(chardata)
  defp message({:report, report}) when is_map(report), do: inspect(report)
  defp message({:report, report}) when is_list(report), do: report |> Map.new() |> inspect()

  defp message({format, args}) when (is_list(format) or is_binary(format)) and is_list(args) do
    format
    |> IO.chardata_to_string()
    |> String.to_charlist()
    |> :io_lib.format(args)
    |> IO.chardata_to_string()
  end

  defp message(other), do: inspect(other)
end
