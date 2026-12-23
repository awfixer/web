defmodule Kingdombot.Telemetry.Exporter do
  @moduledoc """
  Batches logs and metrics and exports them as OTLP/protobuf to Better Stack.

  Traces are exported directly by the OpenTelemetry SDK (`opentelemetry_exporter`)
  with the same Better Stack source endpoint/token. This GenServer owns the
  logs and metrics signals and flushes them periodically or on demand.
  """

  use GenServer

  require Logger

  alias Kingdombot.Telemetry.Payload

  @default_flush_interval_ms 5_000
  @max_logs 500
  @max_series 500

  @type config :: keyword()

  # Public API

  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: __MODULE__)
  end

  @doc "Whether the bot has a Better Stack OTLP endpoint/token configured."
  @spec configured?() :: boolean()
  def configured? do
    Application.get_env(:kingdombot, :betterstack_telemetry, [])
    |> config_from()
    |> is_list()
  end

  @doc false
  def record_log(record) when is_map(record) do
    cast({:log, record})
  end

  @doc "Records a counter increment."
  def count(name, value \\ 1, attributes \\ %{}) when is_binary(name) and is_number(value) do
    cast({:metric, :count, name, value, attributes, "1"})
  end

  @doc "Records a distribution sample (exported as an OTLP histogram)."
  def distribution(name, value, attributes \\ %{}, unit \\ "1")
      when is_binary(name) and is_number(value) do
    cast({:metric, :distribution, name, value, attributes, unit})
  end

  @doc "Records a gauge value."
  def gauge(name, value, attributes \\ %{}, unit \\ "1")
      when is_binary(name) and is_number(value) do
    cast({:metric, :gauge, name, value, attributes, unit})
  end

  @doc "Flushes buffered logs and metrics now."
  @spec flush() :: :ok
  def flush do
    case Process.whereis(__MODULE__) do
      nil -> :ok
      _pid -> GenServer.call(__MODULE__, :flush, 15_000)
    end
  end

  @doc false
  def snapshot do
    case Process.whereis(__MODULE__) do
      nil -> %{logs: [], metrics: []}
      _pid -> GenServer.call(__MODULE__, :snapshot)
    end
  end

  @doc false
  def configure(config, opts \\ []) do
    case Process.whereis(__MODULE__) do
      nil -> :ok
      _pid -> GenServer.call(__MODULE__, {:configure, config, opts})
    end
  end

  # GenServer callbacks

  @impl true
  def init(opts) do
    config =
      opts
      |> Keyword.get(:config, Application.get_env(:kingdombot, :betterstack_telemetry, []))
      |> config_from()

    sender = Keyword.get(opts, :sender, Keyword.get(config || [], :sender, &post_otlp/3))

    interval =
      Keyword.get(
        opts,
        :flush_interval,
        Keyword.get(config || [], :flush_interval, @default_flush_interval_ms)
      )

    state = %{
      config: config,
      sender: sender,
      flush_interval: interval,
      logs: [],
      metrics: %{},
      metrics_started_at: nil,
      timer: nil
    }

    {:ok, schedule_flush(state)}
  end

  @impl true
  def handle_cast({:log, record}, %{config: nil} = state) do
    _ = record
    {:noreply, state}
  end

  def handle_cast({:log, record}, state) do
    logs = [record | state.logs] |> Enum.take(@max_logs)
    {:noreply, %{state | logs: logs}}
  end

  @impl true
  def handle_cast({:metric, _kind, _name, _value, _attributes, _unit}, %{config: nil} = state) do
    {:noreply, state}
  end

  def handle_cast({:metric, kind, name, value, attributes, unit}, state) do
    normalized = Payload.normalize_attributes(attributes)
    key = {kind, name, unit, normalized}

    metrics =
      case Map.get(state.metrics, key) do
        nil ->
          if map_size(state.metrics) >= @max_series do
            state.metrics
          else
            series = %{
              kind: kind,
              name: name,
              unit: unit,
              attributes: normalized,
              total: value,
              values: if(kind == :distribution, do: [value], else: [])
            }

            Map.put(state.metrics, key, series)
          end

        series when kind == :count ->
          Map.put(state.metrics, key, %{series | total: series.total + value})

        series when kind == :distribution ->
          Map.put(state.metrics, key, %{
            series
            | total: series.total + value,
              values: [value | series.values]
          })

        series ->
          Map.put(state.metrics, key, %{series | total: value})
      end

    metrics_started_at = state.metrics_started_at || System.system_time(:millisecond)

    {:noreply, %{state | metrics: metrics, metrics_started_at: metrics_started_at}}
  end

  @impl true
  def handle_call(:flush, _from, state) do
    {:reply, :ok, do_flush(state)}
  end

  def handle_call(:snapshot, _from, state) do
    snapshot = %{logs: Enum.reverse(state.logs), metrics: Map.values(state.metrics)}
    {:reply, snapshot, state}
  end

  def handle_call({:configure, config, opts}, _from, state) do
    cancel_timer(state.timer)
    enabled = config_from(config)

    sender =
      Keyword.get(opts, :sender, Keyword.get(enabled || [], :sender, &post_otlp/3))

    interval =
      Keyword.get(
        opts,
        :flush_interval,
        Keyword.get(enabled || [], :flush_interval, @default_flush_interval_ms)
      )

    new_state = %{
      state
      | config: enabled,
        sender: sender,
        flush_interval: interval,
        logs: [],
        metrics: %{},
        metrics_started_at: nil,
        timer: nil
    }

    {:reply, :ok, schedule_flush(new_state)}
  end

  @impl true
  def handle_info(:flush, state) do
    state = %{do_flush(state) | timer: nil}
    {:noreply, schedule_flush(state)}
  end

  def handle_info(_message, state) do
    {:noreply, state}
  end

  @impl true
  def terminate(_reason, state) do
    cancel_timer(state.timer)
    _ = do_flush(state)
    :ok
  end

  # Internal helpers

  defp cast(message) do
    case Process.whereis(__MODULE__) do
      nil -> :ok
      pid -> GenServer.cast(pid, message)
    end
  end

  defp config_from(config) when is_list(config) do
    endpoint = config |> Keyword.get(:endpoint) |> trim_string()
    token = config |> Keyword.get(:token) |> trim_string()

    if endpoint && token do
      Keyword.merge(config, endpoint: endpoint, token: token)
    else
      nil
    end
  end

  defp config_from(_other), do: nil

  defp trim_string(value) when is_binary(value) do
    case String.trim(value) do
      "" -> nil
      trimmed -> trimmed
    end
  end

  defp trim_string(_value), do: nil

  defp schedule_flush(%{config: nil} = state), do: %{state | timer: nil}

  defp schedule_flush(state) when is_integer(state.flush_interval) do
    timer = Process.send_after(self(), :flush, state.flush_interval)
    %{state | timer: timer}
  end

  defp schedule_flush(state), do: state

  defp cancel_timer(nil), do: :ok
  defp cancel_timer(timer), do: Process.cancel_timer(timer)

  defp do_flush(%{config: nil} = state),
    do: %{state | logs: [], metrics: %{}, metrics_started_at: nil}

  defp do_flush(state) do
    config = state.config
    logs = Enum.reverse(state.logs)
    metrics = Map.values(state.metrics)
    timestamp_ms = System.system_time(:millisecond)
    started_at = state.metrics_started_at || timestamp_ms

    send_payload(state, :logs, Payload.log_envelope(logs, config), logs != [])

    send_payload(
      state,
      :metrics,
      Payload.metrics_envelope(metrics, config, timestamp_ms, started_at),
      metrics != []
    )

    %{state | logs: [], metrics: %{}, metrics_started_at: nil}
  end

  defp send_payload(_state, _signal, _payload, false), do: :ok

  defp send_payload(state, signal, payload, true) do
    try do
      _ = state.sender.(signal, payload, state.config)
      :ok
    rescue
      error ->
        Logger.warning("Better Stack OTLP export failed: #{Exception.message(error)}",
          domain: [:kingdombot_telemetry]
        )

        :ok
    catch
      kind, reason ->
        Logger.warning("Better Stack OTLP export failed: #{inspect({kind, reason})}",
          domain: [:kingdombot_telemetry]
        )

        :ok
    end
  end

  @doc false
  def post_otlp(signal, payload, config) do
    url = String.trim_trailing(config[:endpoint], "/") <> "/v1/#{signal}"
    body = Payload.encode(signal, payload)

    headers = [
      {"authorization", "Bearer #{config[:token]}"},
      {"content-type", "application/x-protobuf"}
    ]

    request = Finch.build(:post, url, headers, body)
    _ = Finch.request(request, Kingdombot.Finch, receive_timeout: 10_000)
    :ok
  end
end
