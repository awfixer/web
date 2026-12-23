defmodule Kingdombot.Telemetry.LoggerHandler do
  @moduledoc """
  Erlang `:logger` handler that forwards application logs to Better Stack's
  OTLP logs endpoint through `Kingdombot.Telemetry.Exporter`.
  """

  @behaviour :logger_handler

  alias Kingdombot.Telemetry.{Exporter, Payload}

  @excluded_domains [:sentry, :kingdombot_telemetry]

  @impl true
  def adding_handler(config), do: {:ok, config}

  @impl true
  def changing_config(_set_or_update, _old_config, new_config), do: {:ok, new_config}

  @impl true
  def removing_handler(_config), do: :ok

  @impl true
  def log(%{level: level, msg: msg, meta: meta}, _handler_config) do
    domain = Map.get(meta || %{}, :domain, [])

    unless Enum.any?(@excluded_domains, &(&1 in domain)) do
      try do
        timestamp_us =
          case Map.get(meta || %{}, :time) do
            time when is_integer(time) -> time
            _other -> System.system_time(:microsecond)
          end

        Exporter.record_log(Payload.log_record(level, msg, meta || %{}, timestamp_us))
      rescue
        _exception -> :ok
      catch
        _kind, _reason -> :ok
      end
    end

    :ok
  end
end
