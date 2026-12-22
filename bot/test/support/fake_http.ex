defmodule Kingdombot.TestHTTP do
  @moduledoc false

  # Process-local fake for `Kingdombot.HTTP` adapters. Safe for async tests
  # because stubs and calls live in the test process's dictionary.
  @behaviour Kingdombot.HTTP.Adapter

  @stubs_key {__MODULE__, :stubs}
  @calls_key {__MODULE__, :calls}

  def reset do
    Process.put(@stubs_key, %{})
    Process.put(@calls_key, [])
    :ok
  end

  @spec stub(:get | :post, String.t(), map() | {:error, term()} | (map() -> term())) :: :ok
  def stub(method, url, response) when method in [:get, :post] and is_binary(url) do
    stubs = Process.get(@stubs_key, %{})
    Process.put(@stubs_key, Map.put(stubs, {method, url}, {:single, response}))
    :ok
  end

  @spec stub_sequence(:get | :post, String.t(), [term()]) :: :ok
  def stub_sequence(method, url, responses)
      when method in [:get, :post] and is_binary(url) and is_list(responses) and responses != [] do
    stubs = Process.get(@stubs_key, %{})
    Process.put(@stubs_key, Map.put(stubs, {method, url}, {:sequence, responses}))
    :ok
  end

  def calls do
    @calls_key
    |> Process.get([])
    |> Enum.reverse()
  end

  @impl true
  def request(method, url, headers, body, opts) do
    call = %{method: method, url: url, headers: headers, body: body, opts: opts}
    Process.put(@calls_key, [call | Process.get(@calls_key, [])])

    stubs = Process.get(@stubs_key, %{})

    case Map.get(stubs, {method, url}) do
      {:single, response} ->
        resolve(response, call)

      {:sequence, [response | rest]} ->
        next =
          if rest == [] do
            {:single, response}
          else
            {:sequence, rest}
          end

        Process.put(@stubs_key, Map.put(stubs, {method, url}, next))
        resolve(response, call)

      {:sequence, []} ->
        raise "No HTTP stub responses left for #{method} #{url}"

      nil ->
        raise "Unexpected HTTP request in test: #{method} #{url}"
    end
  end

  defp resolve(fun, call) when is_function(fun, 1), do: fun.(call)
  defp resolve({:error, reason}, _call), do: {:error, reason}

  defp resolve(%{status: status} = response, _call) do
    {:ok,
     %{
       status: status,
       headers: Map.get(response, :headers, []),
       body: encode_body(Map.get(response, :body, ""))
     }}
  end

  defp encode_body(nil), do: ""
  defp encode_body(body) when is_binary(body), do: body
  defp encode_body(body), do: Jason.encode!(body)
end
