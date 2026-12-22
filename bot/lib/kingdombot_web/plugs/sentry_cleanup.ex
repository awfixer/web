defmodule KingdombotWeb.Plugs.SentryCleanup do
  @moduledoc """
  Clears per-request Sentry context before the response is sent so request
  processes reused for keep-alive connections cannot leak user or interaction
  tags into later requests.
  """

  @behaviour Plug

  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    register_before_send(conn, fn conn ->
      Kingdombot.Sentry.clear_context()
      conn
    end)
  end
end
