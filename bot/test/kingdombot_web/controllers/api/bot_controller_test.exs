defmodule KingdombotWeb.Api.BotControllerTest do
  use KingdombotWeb.ConnCase

  alias Kingdombot.{Accounts, TestDiscordApi, TestHTTP}

  @secret "test-bot-api-secret-0123456789abcdef"
  @discord_id "555000000000000001"
  @discord_id_int 555_000_000_000_000_001

  setup do
    TestHTTP.reset()
    TestDiscordApi.reset()

    on_exit(fn ->
      Accounts.delete_link(@discord_id, :spotify)
      Accounts.delete_link(@discord_id, :github)
    end)

    :ok
  end

  defp signed_conn(conn, method, path, discord_id, body \\ nil) do
    timestamp = System.system_time(:second)
    message = "#{timestamp}\n#{method}\n#{path}\n#{discord_id}"
    signature = :crypto.mac(:hmac, :sha256, @secret, message) |> Base.encode16(case: :lower)

    conn =
      conn
      |> put_req_header("accept", "application/json")
      |> put_req_header("x-acw-bot-timestamp", to_string(timestamp))
      |> put_req_header("x-acw-bot-signature", signature)

    if body do
      conn |> put_req_header("content-type", "application/json") |> Map.put(:body_params, body)
    else
      conn
    end
  end

  test "GET /api/bot/status is public runtime status", %{conn: conn} do
    conn = get(conn, ~p"/api/bot/status")
    body = json_response(conn, 200)
    assert body["version"]
    assert body["discord"]["state"]
  end

  test "user endpoints reject unsigned requests", %{conn: conn} do
    conn = get(conn, ~p"/api/bot/users/#{@discord_id}")
    assert json_response(conn, 401) == %{"error" => "Invalid request signature."}
  end

  test "GET /api/bot/users/:discord_id returns membership, providers, and playback", %{conn: conn} do
    Accounts.put_link(@discord_id, :spotify, %{
      account_id: "sp-1",
      display_name: "Listener",
      access_token: "token",
      refresh_token: "refresh",
      expires_at: System.system_time(:second) + 3600,
      linked_at: "2026-12-22T00:00:00Z"
    })

    TestDiscordApi.configure(
      get_member: {:ok, %Nostrum.Struct.Guild.Member{user_id: @discord_id_int, roles: []}},
      get_user:
        {:ok,
         %Nostrum.Struct.User{
           id: @discord_id_int,
           username: "alice",
           global_name: "Alice",
           avatar: nil
         }}
    )

    TestHTTP.stub(
      :get,
      "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode",
      %{
        status: 200,
        body: %{
          "is_playing" => true,
          "currently_playing_type" => "track",
          "item" => %{
            "name" => "Song Title",
            "duration_ms" => 180_000,
            "external_urls" => %{"spotify" => "https://open.spotify.com/track/t1"},
            "album" => %{
              "name" => "Album Name",
              "external_urls" => %{"spotify" => "https://open.spotify.com/album/a1"},
              "images" => [%{"url" => "https://i.scdn.co/image/large.jpg"}]
            },
            "artists" => [
              %{
                "name" => "Artist One",
                "external_urls" => %{"spotify" => "https://open.spotify.com/artist/x1"}
              }
            ]
          }
        }
      }
    )

    path = "/api/bot/users/#{@discord_id}"
    conn = conn |> signed_conn("GET", path, @discord_id) |> get(path)

    body = json_response(conn, 200)
    assert body["discord_id"] == @discord_id
    assert body["member_state"] == "member"
    assert body["profile"]["username"] == "alice"
    assert body["profile"]["display_name"] == "Alice"
    assert body["profile"]["avatar_url"] =~ "cdn.discordapp.com/embed/avatars/"
    assert body["playback_state"] == "ok"
    assert body["now_playing"]["name"] == "Song Title"
    assert body["now_playing"]["album"]["name"] == "Album Name"

    spotify = Enum.find(body["providers"], &(&1["id"] == "spotify"))
    assert spotify["connected"] == true
    assert spotify["display_name"] == "Listener"
    github = Enum.find(body["providers"], &(&1["id"] == "github"))
    assert github["connected"] == false
  end

  test "GET /api/bot/users/:discord_id reports non-members", %{conn: conn} do
    TestDiscordApi.configure(get_member: {:error, %Nostrum.Error.ApiError{status_code: 404}})

    path = "/api/bot/users/#{@discord_id}"
    conn = conn |> signed_conn("GET", path, @discord_id) |> get(path)

    body = json_response(conn, 200)
    assert body["member_state"] == "not_member"
    assert body["playback_state"] == "not_linked"
  end

  test "POST start returns a provider authorize URL with a signed state", %{conn: conn} do
    path = "/api/bot/users/#{@discord_id}/links/spotify/start"
    conn = conn |> signed_conn("POST", path, @discord_id) |> post(path)

    body = json_response(conn, 200)
    assert body["provider"] == "spotify"
    assert String.starts_with?(body["authorize_url"], "https://accounts.spotify.com/authorize?")
    query = URI.decode_query(URI.parse(body["authorize_url"]).query)
    assert query["redirect_uri"] == "https://discordbot.acw.rest/auth/spotify/callback"

    assert {:ok, %{discord_id: @discord_id, provider: "spotify"}} =
             Kingdombot.BotApi.verify_state(query["state"])
  end

  test "DELETE unlinks a provider", %{conn: conn} do
    Accounts.put_link(@discord_id, :github, %{account_id: "1", login: "octocat"})
    path = "/api/bot/users/#{@discord_id}/links/github"
    conn = conn |> signed_conn("DELETE", path, @discord_id) |> delete(path)

    assert json_response(conn, 200) == %{"ok" => true}
    refute Map.has_key?(Accounts.get_links(@discord_id), :github)
  end

  test "unknown provider returns 400", %{conn: conn} do
    path = "/api/bot/users/#{@discord_id}/links/twitter/start"
    conn = conn |> signed_conn("POST", path, @discord_id) |> post(path)
    assert json_response(conn, 400)["error"] =~ "Invalid"
  end
end
