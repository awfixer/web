defmodule KingdombotWeb.DiscordInteractionsControllerTest do
  use KingdombotWeb.ConnCase

  alias Kingdombot.TestDiscord

  # Real Discord sends the current time; the stale-timestamp test forces an
  # old value explicitly.
  defp fresh_timestamp, do: System.system_time(:second) |> to_string()

  defp signed_post(conn, payload, opts \\ []) do
    body = opts[:body] || Jason.encode!(payload)
    {timestamp, signature} = TestDiscord.sign(body, opts[:timestamp] || fresh_timestamp())
    signature = opts[:signature] || signature

    conn
    |> put_req_header("content-type", "application/json")
    |> put_req_header("x-signature-timestamp", timestamp)
    |> put_req_header("x-signature-ed25519", signature)
    |> post("/api/discord/interactions", body)
  end

  test "responds to a valid Discord PING", %{conn: conn} do
    conn = signed_post(conn, %{type: 1})

    assert json_response(conn, 200) == %{"type" => 1}
    assert get_resp_header(conn, "cache-control") == ["no-store"]
  end

  test "dispatches a valid slash command", %{conn: conn} do
    conn = signed_post(conn, %{type: 2, data: %{name: "ping"}})

    assert json_response(conn, 200) == %{
             "type" => 4,
             "data" => %{"content" => "`[pong]` online."}
           }
  end

  test "returns 401 for a missing signature header", %{conn: conn} do
    body = Jason.encode!(%{type: 1})

    conn =
      conn
      |> put_req_header("content-type", "application/json")
      |> post("/api/discord/interactions", body)

    assert json_response(conn, 401) == %{"error" => "Invalid request signature."}
  end

  test "returns 401 when the signed body is tampered with", %{conn: conn} do
    original = Jason.encode!(%{type: 1})
    tampered = Jason.encode!(%{type: 2, data: %{name: "ping"}})
    {timestamp, signature} = TestDiscord.sign(original, fresh_timestamp())

    conn =
      conn
      |> put_req_header("content-type", "application/json")
      |> put_req_header("x-signature-timestamp", timestamp)
      |> put_req_header("x-signature-ed25519", signature)
      |> post("/api/discord/interactions", tampered)

    assert json_response(conn, 401) == %{"error" => "Invalid request signature."}
  end

  test "returns 401 for a malformed signature", %{conn: conn} do
    conn = signed_post(conn, %{type: 1}, signature: "not-a-signature")

    assert json_response(conn, 401) == %{"error" => "Invalid request signature."}
  end

  test "returns 401 for a stale signed timestamp", %{conn: conn} do
    stale = (System.system_time(:second) - 3600) |> to_string()
    conn = signed_post(conn, %{type: 1}, timestamp: stale)

    assert json_response(conn, 401) == %{"error" => "Stale request timestamp."}
  end

  test "returns 400 for invalid JSON with a valid signature", %{conn: conn} do
    body = "not json"
    {timestamp, signature} = TestDiscord.sign(body, fresh_timestamp())

    conn =
      conn
      |> put_req_header("content-type", "application/json")
      |> put_req_header("x-signature-timestamp", timestamp)
      |> put_req_header("x-signature-ed25519", signature)
      |> post("/api/discord/interactions", body)

    assert json_response(conn, 400) == %{"error" => "Invalid JSON payload."}
  end

  test "returns 503 when DISCORD_PUBLIC_KEY is not configured", %{conn: conn} do
    original = Application.get_env(:kingdombot, :discord_public_key)
    Application.put_env(:kingdombot, :discord_public_key, nil)
    on_exit(fn -> Application.put_env(:kingdombot, :discord_public_key, original) end)

    conn = signed_post(conn, %{type: 1})

    assert json_response(conn, 503) == %{"error" => "Discord interactions are not configured."}
  end
end
