defmodule Kingdombot.HTTP.Finch do
  @moduledoc """
  Default `Kingdombot.HTTP.Adapter` backed by the shared `Kingdombot.Finch`
  pool started in the application supervision tree.
  """

  @behaviour Kingdombot.HTTP.Adapter

  alias Finch.Response

  @impl true
  def request(method, url, headers, body, opts) do
    timeout = Keyword.get(opts, :timeout, 5_000)
    request = Finch.build(method, url, headers, body)

    case Finch.request(request, Kingdombot.Finch,
           pool_timeout: timeout,
           receive_timeout: timeout,
           request_timeout: timeout
         ) do
      {:ok, %Response{status: status, headers: response_headers, body: response_body}} ->
        {:ok, %{status: status, headers: response_headers, body: response_body || ""}}

      {:error, reason} ->
        {:error, reason}
    end
  end
end
