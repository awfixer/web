defmodule KingdombotWeb.Plugs.RequireBetterAuth do
  @moduledoc """
  Gates the status page behind the shared Better Auth session. Redirects
  signed-out visitors to accounts.acw.rest/login with a redirect back to the
  status page; fails closed when the accounts service is unreachable.
  """

  import Plug.Conn

  alias Kingdombot.Accounts.BetterAuth

  def init(opts), do: opts

  def call(conn, _opts) do
    cookie = get_req_header(conn, "cookie") |> Enum.join("; ")

    case BetterAuth.verify_session(cookie) do
      {:ok, user} ->
        assign(conn, :auth_user, user)

      {:error, :not_configured} ->
        conn
        |> put_resp_content_type("text/plain")
        |> send_resp(503, "Sign-in is not configured.")
        |> halt()

      {:error, {:network, _reason}} ->
        conn
        |> put_resp_content_type("text/plain")
        |> send_resp(503, "Sign-in is temporarily unavailable.")
        |> halt()

      {:error, _reason} ->
        conn
        |> put_resp_header("cache-control", "no-store")
        |> put_resp_header("location", login_url())
        |> send_resp(302, "")
        |> halt()
    end
  end

  defp login_url do
    accounts = BetterAuth.accounts_url() || "https://accounts.acw.rest"
    status_url = Application.get_env(:kingdombot, :status_url) || "https://discordbot.acw.rest/"
    accounts <> "/login?redirect=" <> URI.encode_www_form(status_url)
  end
end
