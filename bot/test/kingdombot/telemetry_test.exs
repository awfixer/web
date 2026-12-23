defmodule Kingdombot.TelemetryTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog

  require Logger

  alias Kingdombot.Telemetry.{Exporter, LoggerHandler, Payload}

  @config [
    endpoint: "https://s123.us-west-2a.betterstackdata.com",
    token: "test-token",
    environment: "test",
    release: "kingdombot@test",
    service_name: "kingdombot"
  ]

  setup do
    test_pid = self()

    Exporter.configure(@config,
      sender: fn signal, payload, _config ->
        send(test_pid, {:otlp, signal, payload})
      end,
      flush_interval: 3_600_000
    )

    on_exit(fn -> Exporter.configure([]) end)
    :ok
  end

  describe "OTLP payloads" do
    test "builds a scrubbed log record and encodes protobuf with trace context" do
      record =
        Payload.log_record(
          :warning,
          {:string, "Discord call failed"},
          %{
            request_id: "req-1",
            trace_id: "0123456789abcdef0123456789abcdef",
            span_id: "0123456789abcdef",
            discord_command: "ping",
            discord_token: "secret-token"
          },
          1_700_000_000_000_000
        )

      assert record.time_unix_nano == 1_700_000_000_000_000_000
      assert record.severity_number == 13
      assert record.severity_text == "WARN"
      assert record.body == %{value: {:string_value, "Discord call failed"}}
      assert record.trace_id == Base.decode16!("0123456789abcdef0123456789abcdef", case: :mixed)
      assert record.span_id == Base.decode16!("0123456789abcdef", case: :mixed)

      attributes = Map.new(record.attributes, &{&1.key, &1.value})
      assert attributes["request_id"] == %{value: {:string_value, "req-1"}}
      assert attributes["discord_command"] == %{value: {:string_value, "ping"}}
      refute Map.has_key?(attributes, "discord_token")

      envelope = Payload.log_envelope([record], @config)
      binary = Payload.encode(:logs, envelope)
      assert is_binary(binary)

      decoded =
        :opentelemetry_exporter_logs_service_pb.decode_msg(binary, :export_logs_service_request)

      assert [%{resource_logs: [resource_logs]}] = [decoded]
      assert [%{resource: %{attributes: resource_attributes}}] = [resource_logs]
      resource = Map.new(resource_attributes, &{&1.key, &1.value})

      assert resource["service.name"] == %{value: {:string_value, "kingdombot"}}
      assert resource["deployment.environment.name"] == %{value: {:string_value, "test"}}

      [scope_logs] = resource_logs.scope_logs
      assert [decoded_record] = scope_logs.log_records
      assert decoded_record.time_unix_nano == 1_700_000_000_000_000_000
      assert decoded_record.severity_text == "WARN"
      assert decoded_record.body == %{value: {:string_value, "Discord call failed"}}
      assert decoded_record.trace_id == record.trace_id
      assert decoded_record.span_id == record.span_id
    end

    test "builds and encodes OTLP counter, histogram, and gauge metrics" do
      series = [
        %{
          kind: :count,
          name: "discord.interactions",
          unit: "1",
          attributes: %{"outcome" => "message"},
          total: 3,
          values: []
        },
        %{
          kind: :distribution,
          name: "discord.interaction.duration",
          unit: "millisecond",
          attributes: %{"outcome" => "message"},
          total: 45,
          values: [10, 35]
        },
        %{
          kind: :gauge,
          name: "kingdombot.discord.gateway.connected",
          unit: "1",
          attributes: %{},
          total: 1,
          values: []
        }
      ]

      payload = Payload.metrics_envelope(series, @config, 1_700_000_000_000)
      binary = Payload.encode(:metrics, payload)
      assert is_binary(binary)

      decoded =
        :opentelemetry_exporter_metrics_service_pb.decode_msg(
          binary,
          :export_metrics_service_request
        )

      metrics =
        decoded.resource_metrics |> hd() |> Map.get(:scope_metrics) |> hd() |> Map.get(:metrics)

      count = Enum.find(metrics, &(&1.name == "discord.interactions"))
      assert {:sum, sum} = count.data
      assert sum.aggregation_temporality == :AGGREGATION_TEMPORALITY_DELTA
      assert sum.is_monotonic == true
      count_point = hd(sum.data_points)
      assert count_point.value == {:as_double, 3.0}
      assert count_point.time_unix_nano - count_point.start_time_unix_nano >= 1_000_000

      histogram = Enum.find(metrics, &(&1.name == "discord.interaction.duration"))
      assert histogram.unit == "millisecond"
      assert {:histogram, hist} = histogram.data
      assert hist.aggregation_temporality == :AGGREGATION_TEMPORALITY_DELTA
      point = hd(hist.data_points)
      assert point.time_unix_nano - point.start_time_unix_nano >= 1_000_000
      assert point.count == 2
      assert point.sum == 45.0
      assert point.min == 10.0
      assert point.max == 35.0
      assert length(point.bucket_counts) == length(point.explicit_bounds) + 1
      assert Enum.sum(point.bucket_counts) == 2

      gauge = Enum.find(metrics, &(&1.name == "kingdombot.discord.gateway.connected"))
      assert {:gauge, gauge_data} = gauge.data
      assert hd(gauge_data.data_points).value == {:as_double, 1.0}

      assert Payload.normalize_attributes(%{command: "ping", secret: "x", empty: nil}) == %{
               "command" => "ping",
               "secret" => "[Filtered]"
             }

      assert Payload.scrub_value(%{nested: %{"api_key" => "do-not-send"}, safe: "kept"}) == %{
               nested: %{"api_key" => "[Filtered]"},
               safe: "kept"
             }
    end
  end

  describe "LoggerHandler and Exporter" do
    test "forwards Logger messages as OTLP logs and skips internal domains" do
      previous_level = Logger.level()
      Logger.configure(level: :info)
      on_exit(fn -> Logger.configure(level: previous_level) end)

      :logger.add_handler(:bs_test_logger, LoggerHandler, %{level: :info, config: %{}})
      on_exit(fn -> :logger.remove_handler(:bs_test_logger) end)

      capture_log(fn ->
        Logger.info("Discord interaction handled",
          request_id: "req-1",
          discord_command: "ping"
        )

        Logger.info("Sentry internal log", domain: [:sentry])
        Logger.info("Telemetry internal log", domain: [:kingdombot_telemetry])
      end)

      assert :ok = Exporter.flush()
      assert_receive {:otlp, :logs, payload}

      records =
        payload.resource_logs
        |> hd()
        |> Map.get(:scope_logs)
        |> hd()
        |> Map.get(:log_records)

      assert [record] = records
      assert record.body == %{value: {:string_value, "Discord interaction handled"}}
      attributes = Map.new(record.attributes, &{&1.key, &1.value})
      assert attributes["request_id"] == %{value: {:string_value, "req-1"}}
      assert attributes["discord_command"] == %{value: {:string_value, "ping"}}
    end

    test "batches metrics and flushes them to OTLP" do
      Exporter.count("discord.interactions", 1, %{command: "ping", outcome: "message"})
      Exporter.count("discord.interactions", 1, %{command: "ping", outcome: "message"})

      Exporter.distribution(
        "discord.interaction.duration",
        12,
        %{outcome: "message"},
        "millisecond"
      )

      Exporter.gauge("kingdombot.discord.gateway.connected", 1)

      assert :ok = Exporter.flush()
      assert_receive {:otlp, :metrics, payload}

      metrics =
        payload.resource_metrics
        |> hd()
        |> Map.get(:scope_metrics)
        |> hd()
        |> Map.get(:metrics)

      count = Enum.find(metrics, &(&1.name == "discord.interactions"))
      assert {:sum, sum} = count.data
      point = hd(sum.data_points)
      assert point.value == {:as_double, 2.0}
      assert point.time_unix_nano - point.start_time_unix_nano >= 1_000_000

      attr_map = Map.new(point.attributes, &{&1.key, &1.value})
      assert attr_map["command"] == %{value: {:string_value, "ping"}}

      histogram = Enum.find(metrics, &(&1.name == "discord.interaction.duration"))
      assert histogram.unit == "millisecond"
      assert {:histogram, hist} = histogram.data
      hist_point = hd(hist.data_points)
      assert hist_point.time_unix_nano - hist_point.start_time_unix_nano >= 1_000_000
      assert hist_point.sum == 12.0

      gauge = Enum.find(metrics, &(&1.name == "kingdombot.discord.gateway.connected"))
      assert {:gauge, gauge_data} = gauge.data
      assert hd(gauge_data.data_points).value == {:as_double, 1.0}

      refute_receive {:otlp, :metrics, _payload}
    end
  end
end
