defmodule Kingdombot.Telemetry.Payload do
  @moduledoc """
  Builds OTLP/protobuf log and metric payloads for Better Stack and scrubs
  credential-like values before they leave the bot.

  Maps match the generated `opentelemetry_exporter_*_service_pb.erl` message
  shapes; `encode/2` serializes them to OTLP protobuf.
  """

  @sensitive_key_pattern ~r/(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i
  @redacted "[Filtered]"

  @metadata_keys [
    :request_id,
    :discord_source,
    :discord_interaction_type,
    :discord_command,
    :discord_guild_id,
    :discord_channel_id,
    :discord_user_id,
    :discord_role_id,
    :discord_operation,
    :discord_response_type,
    :interaction_id
  ]

  @histogram_bounds [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]

  @type config :: keyword()

  @doc "Builds one OTLP log record from an Erlang logger event."
  @spec log_record(atom(), term(), map(), integer()) :: map()
  def log_record(level, msg, meta, timestamp_us \\ System.system_time(:microsecond)) do
    severity = severity(level)
    {trace_id, span_id} = trace_context(meta)

    %{
      time_unix_nano: timestamp_us * 1000,
      severity_number: severity.number,
      severity_text: severity.text,
      body: any_value(message(msg)),
      attributes: log_attributes(meta)
    }
    |> put_if(:trace_id, trace_id)
    |> put_if(:span_id, span_id)
  end

  @doc "Wraps log records in an OTLP ExportLogsServiceRequest map."
  @spec log_envelope([map()], config()) :: map()
  def log_envelope(records, config) do
    %{
      resource_logs: [
        %{
          resource: %{attributes: resource_attributes(config)},
          scope_logs: [
            %{
              scope: scope(config),
              log_records: records
            }
          ]
        }
      ]
    }
  end

  @doc "Wraps metric series in an OTLP ExportMetricsServiceRequest map."
  @spec metrics_envelope([map()], config(), integer(), integer() | nil) :: map()
  def metrics_envelope(
        series_list,
        config,
        timestamp_ms \\ System.system_time(:millisecond),
        start_timestamp_ms \\ nil
      ) do
    now_nano = timestamp_ms * 1_000_000
    start_nano = start_time_nano(start_timestamp_ms || timestamp_ms, now_nano)

    metrics =
      Enum.map(series_list, fn series ->
        metric(series, start_nano, now_nano)
      end)

    %{
      resource_metrics: [
        %{
          resource: %{attributes: resource_attributes(config)},
          scope_metrics: [
            %{
              scope: scope(config),
              metrics: metrics
            }
          ]
        }
      ]
    }
  end

  @doc "Serializes a logs or metrics envelope to OTLP protobuf."
  @spec encode(:logs | :metrics, map()) :: binary()
  def encode(:logs, payload) do
    :opentelemetry_exporter_logs_service_pb.encode_msg(payload, :export_logs_service_request)
  end

  def encode(:metrics, payload) do
    :opentelemetry_exporter_metrics_service_pb.encode_msg(
      payload,
      :export_metrics_service_request
    )
  end

  @doc "Normalizes metric attributes for OTLP and strips sensitive/invalid values."
  @spec normalize_attributes(map()) :: %{optional(String.t()) => term()}
  def normalize_attributes(attributes) when is_map(attributes) do
    attributes
    |> Enum.reject(fn {_key, value} -> is_nil(value) end)
    |> Map.new(fn {key, value} ->
      key = to_string(key)

      if sensitive_key?(key) do
        {key, @redacted}
      else
        {key, sanitize_attribute(scrub_value(value))}
      end
    end)
  end

  def normalize_attributes(_other), do: %{}

  @doc "Recursively replaces credential-like keys with a redaction marker."
  @spec scrub_value(term()) :: term()
  def scrub_value(%_{} = struct), do: struct |> Map.from_struct() |> scrub_value()

  def scrub_value(map) when is_map(map) do
    Map.new(map, fn {key, value} ->
      if sensitive_key?(key) do
        {key, @redacted}
      else
        {key, scrub_value(value)}
      end
    end)
  end

  def scrub_value(list) when is_list(list), do: Enum.map(list, &scrub_value/1)
  def scrub_value(value), do: value

  @doc false
  def sanitize_attribute(value) when is_binary(value) or is_boolean(value), do: value
  def sanitize_attribute(value) when is_atom(value), do: Atom.to_string(value)
  def sanitize_attribute(value) when is_integer(value) or is_float(value), do: value
  def sanitize_attribute(value), do: inspect(value)

  defp metric(%{kind: :count} = series, start_nano, now_nano) do
    %{
      name: series.name,
      unit: Map.get(series, :unit, "1"),
      data:
        {:sum,
         %{
           data_points: [
             number_data_point(series.attributes, series.total, start_nano, now_nano)
           ],
           aggregation_temporality: :AGGREGATION_TEMPORALITY_DELTA,
           is_monotonic: true
         }}
    }
  end

  defp metric(%{kind: :gauge} = series, start_nano, now_nano) do
    %{
      name: series.name,
      unit: Map.get(series, :unit, "1"),
      data:
        {:gauge,
         %{
           data_points: [
             number_data_point(series.attributes, series.total, start_nano, now_nano)
           ]
         }}
    }
  end

  defp metric(%{kind: :distribution} = series, start_nano, now_nano) do
    values = series.values
    sorted = Enum.sort(values)
    cumulative = Enum.map(@histogram_bounds, fn bound -> Enum.count(values, &(&1 <= bound)) end)

    bucket_counts =
      cumulative
      |> Enum.with_index()
      |> Enum.map(fn {count, index} ->
        if index == 0, do: count, else: count - Enum.at(cumulative, index - 1)
      end)
      |> Kernel.++([length(values) - List.last(cumulative)])

    %{
      name: series.name,
      unit: Map.get(series, :unit, "1"),
      data:
        {:histogram,
         %{
           data_points: [
             %{
               attributes: attributes(series.attributes),
               start_time_unix_nano: start_nano,
               time_unix_nano: now_nano,
               count: length(values),
               sum: Enum.sum(values),
               bucket_counts: bucket_counts,
               explicit_bounds: @histogram_bounds,
               min: List.first(sorted) || 0,
               max: List.last(sorted) || 0
             }
           ],
           aggregation_temporality: :AGGREGATION_TEMPORALITY_DELTA
         }}
    }
  end

  defp number_data_point(series_attributes, value, start_nano, time_nano) do
    %{
      attributes: attributes(series_attributes),
      start_time_unix_nano: start_nano,
      time_unix_nano: time_nano,
      value: {:as_double, value}
    }
  end

  # Better Stack drops delta sums with very short windows (nanosecond scale);
  # keep at least 1ms so rounding cannot collapse the window.
  defp start_time_nano(start_ms, now_nano) do
    candidate = start_ms * 1_000_000
    earliest_safe_start = max(now_nano - 1_000_000, 0)

    if candidate < earliest_safe_start do
      candidate
    else
      earliest_safe_start
    end
  end

  defp attributes(series_attributes) do
    series_attributes
    |> Enum.sort_by(fn {key, _value} -> to_string(key) end)
    |> Enum.map(fn {key, value} -> key_value(key, value) end)
  end

  defp resource_attributes(config) do
    [
      {"service.name", config[:service_name] || "kingdombot"},
      {"service.namespace", "acw-rest"},
      {"deployment.environment.name", config[:environment] || "development"}
    ]
    |> maybe_add_attribute("service.version", config[:release])
    |> Enum.map(fn {key, value} -> key_value(key, value) end)
  end

  defp maybe_add_attribute(attributes, _key, nil), do: attributes

  defp maybe_add_attribute(attributes, key, value),
    do: attributes ++ [{key, sanitize_attribute(value)}]

  defp scope(config) do
    %{name: config[:service_name] || "kingdombot"}
    |> put_if(:version, config[:release])
  end

  defp log_attributes(meta) do
    meta
    |> Enum.filter(fn {key, _value} -> key in @metadata_keys end)
    |> Enum.reject(fn {_key, value} -> is_nil(value) end)
    |> Enum.sort_by(fn {key, _value} -> to_string(key) end)
    |> Enum.map(fn {key, value} ->
      value = value |> scrub_value() |> sanitize_attribute()
      key_value(key, value)
    end)
  end

  defp key_value(key, value) do
    %{key: to_string(key), value: any_value(value)}
  end

  defp any_value(value) when is_boolean(value), do: %{value: {:bool_value, value}}
  defp any_value(value) when is_integer(value), do: %{value: {:int_value, value}}
  defp any_value(value) when is_float(value), do: %{value: {:double_value, value}}
  defp any_value(value), do: %{value: {:string_value, sanitize_attribute(value)}}

  defp trace_context(%{trace_id: trace_id, span_id: span_id})
       when is_binary(trace_id) and is_binary(span_id) do
    {decode_hex_id(trace_id, 16), decode_hex_id(span_id, 8)}
  end

  defp trace_context(_meta), do: {nil, nil}

  defp decode_hex_id(value, byte_length) do
    expected_chars = byte_length * 2

    if byte_size(value) == expected_chars do
      case Base.decode16(value, case: :mixed) do
        {:ok, binary} -> binary
        :error -> nil
      end
    end
  end

  defp severity(level) when level in [:emergency, :alert, :critical, :error],
    do: %{number: 17, text: "ERROR"}

  defp severity(level) when level in [:warning, :warn], do: %{number: 13, text: "WARN"}
  defp severity(:notice), do: %{number: 10, text: "NOTICE"}
  defp severity(:info), do: %{number: 9, text: "INFO"}
  defp severity(:debug), do: %{number: 5, text: "DEBUG"}
  defp severity(_level), do: %{number: 9, text: "INFO"}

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

  defp put_if(map, _key, nil), do: map
  defp put_if(map, key, value), do: Map.put(map, key, value)

  defp sensitive_key?(key) when is_binary(key), do: Regex.match?(@sensitive_key_pattern, key)
  defp sensitive_key?(key) when is_atom(key), do: sensitive_key?(Atom.to_string(key))
  defp sensitive_key?(_key), do: false
end
