defmodule Kingdombot.LogStore do
  @moduledoc """
  Raw application log sink into the central Neon `logs` database (`app_logs`).

  Logs still go to stdout and Better Stack through the existing logger
  handlers; this GenServer buffers the same Erlang `:logger` events and batches
  them into Postgres when `LOGS_DATABASE_URL` is configured.
  """

  use GenServer

  require Logger

  alias Kingdombot.DB

  @flush_interval_ms 1_000
  @max_batch 200

  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))
  end

  @doc "True when the raw log database sink is configured."
  @spec configured?() :: boolean()
  def configured? do
    case Application.get_env(:kingdombot, :logs_database_url) do
      url when is_binary(url) and url != "" -> true
      _other -> false
    end
  end

  @spec record(atom(), String.t(), map(), integer(), GenServer.server()) :: :ok
  def record(
        level,
        message,
        fields \\ %{},
        timestamp_us \\ System.system_time(:microsecond),
        server \\ __MODULE__
      ) do
    case GenServer.whereis(server) do
      nil ->
        :ok

      pid ->
        GenServer.cast(pid, {:record, level, message, fields, timestamp_us})
        :ok
    end
  end

  @doc "Flushes buffered rows now (used by tests and shutdown)."
  @spec flush(GenServer.server()) :: :ok
  def flush(server \\ __MODULE__) do
    case GenServer.whereis(server) do
      nil -> :ok
      _pid -> GenServer.call(server, :flush, 15_000)
    end
  end

  @doc "Returns the number of rows waiting to be written (used by tests)."
  @spec buffered(GenServer.server()) :: non_neg_integer()
  def buffered(server \\ __MODULE__) do
    case GenServer.whereis(server) do
      nil -> 0
      _pid -> GenServer.call(server, :buffered)
    end
  end

  @impl true
  def init(opts) do
    Process.flag(:trap_exit, true)
    url = Keyword.get(opts, :database_url, Application.get_env(:kingdombot, :logs_database_url))
    query_fun = Keyword.get(opts, :query_fun)
    service = Keyword.get(opts, :service, "kingdombot")
    environment = Keyword.get(opts, :environment, default_environment())
    release = Keyword.get(opts, :release, default_release())
    interval = Keyword.get(opts, :flush_interval, @flush_interval_ms)

    state = %{
      conn: nil,
      query_fun: query_fun,
      service: service,
      environment: environment,
      release: release,
      interval: interval,
      buffer: [],
      timer: nil,
      url: url
    }

    state = if query_fun || (is_binary(url) and url != ""), do: connect(state), else: state
    {:ok, schedule_flush(state)}
  end

  defp connect(%{query_fun: fun} = state) when is_function(fun, 2), do: state

  defp connect(%{url: url} = state) do
    opts =
      url
      |> DB.parse_url()
      |> Keyword.delete(:name)
      |> Keyword.put(:pool_size, 1)
      |> Keyword.put(:name, :"kingdombot_log_store_conn_#{System.unique_integer([:positive])}")

    case Postgrex.start_link(opts) do
      {:ok, conn} ->
        %{state | conn: conn}

      {:error, _reason} ->
        %{state | conn: nil}
    end
  rescue
    _exception -> %{state | conn: nil}
  catch
    _kind, _reason -> %{state | conn: nil}
  end

  @impl true
  def handle_cast({:record, level, message, fields, timestamp_us}, state) do
    row = %{
      timestamp_us: timestamp_us,
      level: normalize_level(level),
      message: truncate(to_string(message), 8_000),
      fields: fields,
      service: state.service,
      environment: state.environment,
      release: state.release
    }

    buffer = [row | state.buffer]

    if length(buffer) >= @max_batch do
      {:noreply, %{do_flush(state, buffer) | buffer: []}}
    else
      {:noreply, %{state | buffer: buffer}}
    end
  end

  @impl true
  def handle_call(:flush, _from, state) do
    {:reply, :ok, %{do_flush(state, state.buffer) | buffer: []}}
  end

  def handle_call(:buffered, _from, state) do
    {:reply, length(state.buffer), state}
  end

  @impl true
  def handle_info(:flush, state) do
    state = %{do_flush(state, state.buffer) | buffer: [], timer: nil}
    {:noreply, schedule_flush(state)}
  end

  def handle_info({:EXIT, pid, _reason}, %{conn: pid} = state) do
    {:noreply, %{state | conn: nil}}
  end

  def handle_info(_message, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, state) do
    cancel_timer(state.timer)
    _ = do_flush(state, state.buffer)
    :ok
  end

  defp do_flush(state, []), do: state

  defp do_flush(%{query_fun: fun} = state, buffer) when is_function(fun, 2) do
    try do
      _ = fun.(sql(), params(Enum.reverse(buffer)))
    rescue
      _exception -> :ok
    catch
      _kind, _reason -> :ok
    end

    state
  end

  defp do_flush(%{conn: nil} = state, _buffer), do: state

  defp do_flush(state, buffer) do
    try do
      _ = Postgrex.query!(state.conn, sql(), params(Enum.reverse(buffer)), timeout: 10_000)
    rescue
      _exception -> :ok
    catch
      _kind, _reason -> :ok
    end

    state
  end

  defp sql do
    "INSERT INTO app_logs (ts, service, environment, release, level, message, fields) " <>
      "VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)"
  end

  defp params(rows) do
    Enum.flat_map(rows, fn row ->
      timestamp = DateTime.from_unix!(row.timestamp_us, :microsecond)

      fields =
        try do
          Jason.encode!(row.fields)
        rescue
          _exception -> "{}"
        end

      [
        timestamp,
        row.service,
        row.environment,
        row.release,
        row.level,
        row.message,
        fields
      ]
    end)
  end

  defp schedule_flush(%{timer: nil, interval: interval} = state) when is_integer(interval) do
    %{state | timer: Process.send_after(self(), :flush, interval)}
  end

  defp schedule_flush(state), do: state

  defp cancel_timer(nil), do: :ok
  defp cancel_timer(timer), do: Process.cancel_timer(timer)

  defp normalize_level(level) when level in [:emergency, :alert, :critical, :error], do: "error"
  defp normalize_level(level) when level in [:warning, :warn], do: "warn"
  defp normalize_level(:notice), do: "notice"
  defp normalize_level(:info), do: "info"
  defp normalize_level(:debug), do: "debug"
  defp normalize_level(_level), do: "info"

  defp truncate(value, max) when byte_size(value) > max, do: binary_part(value, 0, max) <> "…"
  defp truncate(value, _max), do: value

  defp default_environment do
    Application.get_env(:kingdombot, :betterstack_telemetry, [])
    |> Keyword.get(:environment)
    |> Kernel.||(System.get_env("BETTERSTACK_ENVIRONMENT"))
    |> Kernel.||("production")
  end

  defp default_release do
    Application.get_env(:kingdombot, :betterstack_telemetry, [])
    |> Keyword.get(:release)
  end
end
