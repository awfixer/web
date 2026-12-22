defmodule KingdombotWeb.PageControllerTest do
  use KingdombotWeb.ConnCase

  alias Kingdombot.TestHTTP

  @session_url "https://accounts.acw.rest/api/auth/get-session"

  setup do
    TestHTTP.reset()
    :ok
  end

  test "GET / redirects signed-out visitors to accounts.acw.rest login", %{conn: conn} do
    conn = get(conn, ~p"/")

    location = redirected_to(conn)
    assert String.starts_with?(location, "https://accounts.acw.rest/login?redirect=")

    assert URI.decode_query(URI.parse(location).query)["redirect"] ==
             "https://discordbot.acw.rest/"

    assert TestHTTP.calls() == []
  end

  test "GET / renders the status page for an MFA-verified Better Auth session", %{conn: conn} do
    TestHTTP.stub(:get, @session_url, %{
      status: 200,
      body: %{
        "user" => %{"id" => "user_1", "name" => "Acw", "email" => "a@acw.rest"},
        "session" => %{"mfaVerified" => true}
      }
    })

    conn =
      conn
      |> put_req_header("cookie", "better-auth.session_token=abc")
      |> get(~p"/")

    body = html_response(conn, 200)
    assert body =~ "Kingdombot"
    assert body =~ "Discord gateway"
    assert body =~ "/ping"
    assert body =~ "/status"
    assert body =~ "/health"
    assert body =~ "a@acw.rest"
    assert body =~ "https://dash.acw.rest"
  end

  test "GET / rejects a Better Auth session that is not MFA verified", %{conn: conn} do
    TestHTTP.stub(:get, @session_url, %{
      status: 200,
      body: %{
        "user" => %{"id" => "user_1"},
        "session" => %{"mfaVerified" => false}
      }
    })

    conn =
      conn
      |> put_req_header("cookie", "better-auth.session_token=abc")
      |> get(~p"/")

    assert redirected_to(conn) =~ "https://accounts.acw.rest/login"
  end

  test "GET / fails closed when accounts.acw.rest is unreachable", %{conn: conn} do
    TestHTTP.stub(:get, @session_url, {:error, :timeout})

    conn =
      conn
      |> put_req_header("cookie", "better-auth.session_token=abc")
      |> get(~p"/")

    assert response(conn, 503) =~ "temporarily unavailable"
  end

  test "GET /assets/app.css serves the acw design tokens", %{conn: conn} do
    conn = get(conn, ~p"/assets/app.css")

    body = response(conn, 200)
    assert body =~ "--background"
    assert body =~ "light-dark("
    assert get_resp_header(conn, "content-type") |> hd() =~ "text/css"
  end
end
