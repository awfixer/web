defmodule Kingdombot.HTTP do
  @moduledoc """
  Shared outbound HTTP client for OAuth and linked-account provider APIs.

  The low-level transport is selected with the `:http_adapter` application env
  so tests can stub requests without opening sockets. Telemetry only records
  the method, host, path, and status/outcome. Headers, bodies, and query strings
  (which carry OAuth codes, state, and tokens) are never logged.
  """

  alias Kingdombot.HTTP.Adapter

  @type response :: Adapter.response()

  @spec get(String.t(), [{String.t(), String.t()}], keyword()) ::
          {:ok, response()} | {:error, term()}
  def get(url, headers \\ [], opts \\ []) do
    request(:get, url, headers, nil, opts)
  end

  @spec post_form(String.t(), [{String.t(), String.t()}], Enumerable.t(), keyword()) ::
          {:ok, response()} | {:error, term()}
  def post_form(url, headers \\ [], fields, opts \\ []) do
    body = URI.encode_query(fields)
    headers = [{"content-type", "application/x-www-form-urlencoded"} | headers]
    request(:post, url, headers, body, opts)
  end

  @spec request(:get | :post, String.t(), [{String.t(), String.t()}], binary() | nil, keyword()) ::
          {:ok, response()} | {:error, term()}
  def request(method, url, headers, body, opts \\ []) do
    uri = URI.parse(url)
    method_string = method |> to_string() |> String.upcase()
    host = uri.host || "unknown"
    path = uri.path || "/"

    span_attributes = %{
      "http.request.method" => method_string,
      "server.address" => host,
      "url.path" => path
    }

    started_at = System.monotonic_time(:millisecond)

    result =
      Kingdombot.Sentry.span("http.client.request", span_attributes, fn ->
        result = adapter().request(method, url, headers, body, opts)
        {outcome, status} = result_outcome(result)

        if is_integer(status) do
          OpenTelemetry.Tracer.set_attribute("http.response.status_code", status)
        end

        if outcome in ["error", "server_error"] do
          OpenTelemetry.Tracer.set_status(OpenTelemetry.status(:error, outcome))
        end

        result
      end)

    duration_ms = System.monotonic_time(:millisecond) - started_at
    {outcome, status} = result_outcome(result)
    metric_attributes = %{method: method_string, host: host, outcome: outcome}

    Kingdombot.Sentry.count("http.client.requests", metric_attributes)

    Kingdombot.Sentry.distribution(
      "http.client.duration",
      duration_ms,
      metric_attributes,
      "millisecond"
    )

    Kingdombot.Sentry.add_breadcrumb(
      "http.client",
      "HTTP #{method_string} #{host}#{path}",
      %{method: method_string, host: host, path: path, outcome: outcome, status: status},
      breadcrumb_level(outcome)
    )

    result
  end

  defp adapter do
    Application.get_env(:kingdombot, :http_adapter, Kingdombot.HTTP.Finch)
  end

  defp result_outcome({:ok, %{status: status}}) when status in 200..299, do: {"success", status}

  defp result_outcome({:ok, %{status: status}}) when status in 400..499,
    do: {"client_error", status}

  defp result_outcome({:ok, %{status: status}}) when status >= 500, do: {"server_error", status}
  defp result_outcome({:ok, %{status: status}}), do: {"unexpected", status}
  defp result_outcome({:error, _reason}), do: {"error", nil}
  defp result_outcome(_other), do: {"unexpected", nil}

  defp breadcrumb_level(outcome) when outcome in ["error", "server_error"], do: :warning
  defp breadcrumb_level(_outcome), do: :info
end
