defmodule KingdombotWeb.OAuthCallbackControllerTest do
  use KingdombotWeb.ConnCase

  alias Kingdombot.{Accounts, BotApi, TestHTTP}

  @spotify_token_url "https://accounts.spotify.com/api/token"
  @spotify_profile_url "https://api.spotify.com/v1/me"

  setup do
    TestHTTP.reset()
    Kingdombot.TestDiscordApi.reset()

    discord_id =
      (3_000_000_000_000_000 + System.unique_integer([:positive])) |> Integer.to_string()

    on_exit(fn ->
      Accounts.delete_link(discord_id, :spotify)
      Accounts.delete_link(discord_id, :github)
    end)

    %{discord_id: discord_id}
  end

  test "connects Spotify through a signed state and redirects to the dashboard", %{
    conn: conn,
    discord_id: discord_id
  } do
    {:ok, state} = BotApi.sign_state(discord_id, "spotify")

    TestHTTP.stub(:post, @spotify_token_url, %{
      status: 200,
      body: %{
        "access_token" => "sp-access",
        "refresh_token" => "sp-refresh",
        "expires_in" => 3600,
        "scope" => "user-read-currently-playing"
      }
    })

    TestHTTP.stub(:get, @spotify_profile_url, %{
      status: 200,
      body: %{"id" => "spotify-user", "display_name" => "Music Fan"}
    })

    conn = get(conn, "/auth/spotify/callback?code=code-123&state=#{state}")

    assert redirected_to(conn) == "https://dash.acw.rest/connections?linked=spotify"

    links = Accounts.get_links(discord_id)
    assert links.spotify.display_name == "Music Fan"
  end

  test "rejects an invalid state without calling the provider", %{conn: conn} do
    conn = get(conn, "/auth/spotify/callback?code=code-123&state=bogus")

    assert redirected_to(conn) == "https://dash.acw.rest/connections?error=expired"
    assert TestHTTP.calls() == []
  end

  test "a state minted for another provider is rejected", %{conn: conn, discord_id: discord_id} do
    {:ok, state} = BotApi.sign_state(discord_id, "github")
    conn = get(conn, "/auth/spotify/callback?code=code-123&state=#{state}")

    assert redirected_to(conn) == "https://dash.acw.rest/connections?error=expired"
    assert TestHTTP.calls() == []
  end

  test "provider cancellation redirects with a cancelled error", %{conn: conn} do
    conn = get(conn, "/auth/github/callback?error=access_denied")
    assert redirected_to(conn) == "https://dash.acw.rest/connections?error=cancelled"
  end
end
