defmodule Kingdombot.Discord.TrackCommandsTest do
  use ExUnit.Case, async: true

  alias Kingdombot.{Accounts, TestHTTP}
  alias Kingdombot.Discord.{Commands, Interactions}
  alias Nostrum.Struct.{ApplicationCommandInteractionData, Interaction, User}

  @user_id 555_000_000_000_000_001
  @playing_url "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode"
  @token_url "https://accounts.spotify.com/api/token"

  setup do
    TestHTTP.reset()

    name = :"accounts_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({Accounts, name: name, file: nil}, id: name)
    start_supervised!(spec)

    %{accounts: name}
  end

  defp link_spotify!(accounts, overrides \\ %{}) do
    link =
      Map.merge(
        %{
          account_id: "spotify-user",
          display_name: "Listener",
          access_token: "access-token",
          refresh_token: "refresh-token",
          expires_at: System.system_time(:second) + 3600,
          scopes: "user-read-currently-playing",
          linked_at: "2026-12-22T00:00:00Z"
        },
        overrides
      )

    :ok = Accounts.put_link(@user_id, :spotify, link, accounts)
  end

  defp payload(command, user_id \\ @user_id) do
    %{
      "type" => 2,
      "data" => %{"name" => command},
      "guild_id" => "100",
      "channel_id" => "200",
      "member" => %{
        "user" => %{"id" => to_string(user_id), "username" => "alice"}
      }
    }
  end

  defp track_payload do
    %{
      "is_playing" => true,
      "progress_ms" => 500,
      "currently_playing_type" => "track",
      "item" => %{
        "id" => "track123",
        "name" => "Song Title",
        "duration_ms" => 180_000,
        "is_local" => false,
        "external_urls" => %{"spotify" => "https://open.spotify.com/track/track123"},
        "album" => %{
          "id" => "album456",
          "name" => "Album Name",
          "external_urls" => %{"spotify" => "https://open.spotify.com/album/album456"},
          "images" => [%{"url" => "https://i.scdn.co/image/large.jpg"}]
        },
        "artists" => [
          %{
            "id" => "artist1",
            "name" => "Artist One",
            "external_urls" => %{"spotify" => "https://open.spotify.com/artist/artist1"}
          },
          %{
            "id" => "artist2",
            "name" => "Artist Two",
            "external_urls" => %{"spotify" => "https://open.spotify.com/artist/artist2"}
          }
        ]
      }
    }
  end

  defp episode_payload do
    %{
      "is_playing" => true,
      "currently_playing_type" => "episode",
      "item" => %{
        "id" => "episode123",
        "name" => "Episode Name",
        "external_urls" => %{"spotify" => "https://open.spotify.com/episode/episode123"},
        "images" => [%{"url" => "https://i.scdn.co/image/episode.jpg"}]
      }
    }
  end

  defp ephemeral_content(response) do
    assert %{type: 4, data: %{content: content, flags: 64}} = response
    content
  end

  test "registers /link, /track, /album, and /artist definitions" do
    definitions = Commands.definitions()
    names = Enum.map(definitions, & &1.name)

    for name <- ["link", "track", "album", "artist"] do
      assert name in names
      definition = Enum.find(definitions, &(&1.name == name))
      assert definition.type == 1
      assert String.length(definition.description) <= 100
      assert String.length(definition.description) > 0
    end
  end

  test "/link returns the connections URL without touching Spotify or the database" do
    response = Interactions.handle(payload("link"))
    content = ephemeral_content(response)
    assert content =~ "https://dash.acw.rest/connections"
    assert TestHTTP.calls() == []
  end

  test "defers music commands and edits the original response with the embed", %{
    accounts: accounts
  } do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})
    parent = self()

    interaction =
      payload("track")
      |> Map.merge(%{"application_id" => "app-1", "token" => "tok-1"})

    response =
      Interactions.handle(interaction,
        accounts: accounts,
        defer_music_commands: true,
        start_task: fn fun -> fun.() end,
        edit_response: fn application_id, token, edit_payload ->
          send(parent, {:edited, application_id, token, edit_payload})
          :ok
        end
      )

    assert response == %{type: 5}
    assert_receive {:edited, "app-1", "tok-1", %{embeds: [embed]}}
    assert embed.title == "Song Title"
  end

  test "deferred music errors delete the public deferral and send an ephemeral follow-up", %{
    accounts: accounts
  } do
    parent = self()

    interaction =
      payload("track")
      |> Map.merge(%{"application_id" => "app-1", "token" => "tok-1"})

    response =
      Interactions.handle(interaction,
        accounts: accounts,
        defer_music_commands: true,
        start_task: fn fun -> fun.() end,
        edit_response: fn _app, _token, _payload ->
          send(parent, :edited)
          :ok
        end,
        delete_response: fn application_id, token ->
          send(parent, {:deleted, application_id, token})
          :ok
        end,
        create_followup: fn application_id, token, followup_payload ->
          send(parent, {:followup, application_id, token, followup_payload})
          :ok
        end
      )

    assert response == %{type: 5}
    assert_receive {:deleted, "app-1", "tok-1"}
    assert_receive {:followup, "app-1", "tok-1", %{content: content, flags: 64}}
    assert content =~ "[not linked]"
    refute_received :edited
  end

  test "/track shares a public embed with track, artists, album, and art", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    response = Interactions.handle(payload("track"), accounts: accounts)

    assert %{type: 4, data: %{embeds: [embed]}} = response
    refute Map.has_key?(response.data, :flags)
    refute Map.has_key?(response.data, :content)

    assert embed.title == "Song Title"
    assert embed.url == "https://open.spotify.com/track/track123"
    assert embed.description == "`[track]` by Artist One, Artist Two\n`[album]` Album Name"
    refute Map.has_key?(embed, :color)
    assert embed.thumbnail == %{url: "https://i.scdn.co/image/large.jpg"}

    assert embed.footer == %{
             text: "Spotify",
             icon_url: "https://discordbot.acw.rest/assets/spotify-icon.png"
           }
  end

  test "/album shares the current album", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    response = Interactions.handle(payload("album"), accounts: accounts)

    assert %{type: 4, data: %{embeds: [embed]}} = response
    assert embed.title == "Album Name"
    assert embed.url == "https://open.spotify.com/album/album456"
    assert embed.description == "`[album]` by Artist One, Artist Two"
    refute Map.has_key?(embed, :color)
    assert embed.thumbnail == %{url: "https://i.scdn.co/image/large.jpg"}
  end

  test "/artist shares the first artist", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    response = Interactions.handle(payload("artist"), accounts: accounts)

    assert %{type: 4, data: %{embeds: [embed]}} = response
    assert embed.title == "Artist One"
    assert embed.url == "https://open.spotify.com/artist/artist1"
    assert embed.description == "`[artist]` on Spotify"
    assert embed.thumbnail == %{url: "https://i.scdn.co/image/large.jpg"}
  end

  test "works for gateway interactions too", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    interaction = %Interaction{
      type: 2,
      data: %ApplicationCommandInteractionData{name: "track"},
      user: %User{id: @user_id}
    }

    assert %{type: 4, data: %{embeds: [%{title: "Song Title"}]}} =
             Interactions.handle(interaction, accounts: accounts)
  end

  test "works as a user app command in a DM (no guild, top-level user)", %{
    accounts: accounts
  } do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    payload = %{
      "type" => 2,
      "data" => %{"name" => "track"},
      "context" => 1,
      "channel_id" => "200",
      "user" => %{"id" => to_string(@user_id), "username" => "alice"},
      "authorizing_integration_owners" => %{"1" => to_string(@user_id)}
    }

    assert %{type: 4, data: %{embeds: [embed]}} =
             Interactions.handle(payload, accounts: accounts)

    assert embed.title == "Song Title"
  end

  test "asks the user to link Spotify when no account is linked", %{accounts: accounts} do
    response = Interactions.handle(payload("track"), accounts: accounts)
    content = ephemeral_content(response)

    assert content =~ "[not linked]"
    assert content =~ "https://dash.acw.rest/connections"
    assert TestHTTP.calls() == []
  end

  test "reports when nothing is playing", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 204, body: ""})

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "[nothing playing]"
  end

  test "reports when the current item cannot be shared", %{accounts: accounts} do
    link_spotify!(accounts)

    TestHTTP.stub(:get, @playing_url, %{
      status: 200,
      body: %{"currently_playing_type" => "ad", "item" => %{"name" => "Ad"}}
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "can't be shared"
  end

  test "shares podcast episodes with /track but not /album or /artist", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: episode_payload()})

    assert %{type: 4, data: %{embeds: [embed]}} =
             Interactions.handle(payload("track"), accounts: accounts)

    assert embed.title == "Episode Name"
    assert embed.url == "https://open.spotify.com/episode/episode123"
    assert embed.description == "`[episode]` Podcast episode on Spotify"
    assert embed.thumbnail == %{url: "https://i.scdn.co/image/episode.jpg"}

    assert ephemeral_content(Interactions.handle(payload("album"), accounts: accounts)) =~
             "isn't a music track"

    assert ephemeral_content(Interactions.handle(payload("artist"), accounts: accounts)) =~
             "isn't a shareable artist"
  end

  test "asks the user to reconnect when Spotify rejects the refresh token", %{accounts: accounts} do
    link_spotify!(accounts, %{expires_at: System.system_time(:second) - 10})

    TestHTTP.stub(:post, @token_url, %{
      status: 400,
      body: %{"error" => "invalid_grant"}
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "[expired]"
    assert content =~ "https://dash.acw.rest/connections"
  end

  test "returns a friendly error when Spotify is unreachable", %{accounts: accounts} do
    link_spotify!(accounts)
    TestHTTP.stub(:get, @playing_url, {:error, :timeout})

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "[error]` Couldn't reach Spotify"
  end

  test "explains a 403 with the likely Spotify causes", %{accounts: accounts} do
    link_spotify!(accounts)

    TestHTTP.stub(:get, @playing_url, %{
      status: 403,
      body: %{"error" => %{"status" => 403, "message" => "Forbidden"}}
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "403"
    assert content =~ "allowlist"
    assert content =~ "Spotify Premium"
    assert content =~ "scope"
    assert content =~ "Premium"
  end

  test "reports quota exhaustion and rate limits clearly without auto-retrying", %{
    accounts: accounts
  } do
    link_spotify!(accounts)

    TestHTTP.stub(:get, @playing_url, %{
      status: 429,
      headers: [{"retry-after", "90"}],
      body: %{
        "error" => %{
          "status" => 429,
          "message" => "Too many requests",
          "reason" => "QUOTA_EXCEEDED"
        }
      }
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "temporarily unavailable"
    assert content =~ "1m 30s"
    assert length(TestHTTP.calls()) == 1

    TestHTTP.reset()
    link_spotify!(accounts)

    TestHTTP.stub(:get, @playing_url, %{
      status: 429,
      headers: [{"retry-after", "60"}],
      body: %{"error" => %{"status" => 429, "message" => "Too many requests"}}
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "rate limiting requests"
    assert content =~ "1 minute"
    assert length(TestHTTP.calls()) == 1
  end

  test "reports misconfigured Spotify app credentials and keeps the link", %{
    accounts: accounts
  } do
    link_spotify!(accounts, %{expires_at: System.system_time(:second) - 10})

    TestHTTP.stub(:post, @token_url, %{
      status: 400,
      body: %{"error" => "invalid_client", "error_description" => "bad secret"}
    })

    content = ephemeral_content(Interactions.handle(payload("track"), accounts: accounts))
    assert content =~ "credentials are misconfigured"
    assert {:ok, _link} = Kingdombot.Accounts.get_link(@user_id, :spotify, accounts)
  end

  test "handles interactions without an identifiable user", %{accounts: accounts} do
    content =
      ephemeral_content(
        Interactions.handle(%{"type" => 2, "data" => %{"name" => "track"}}, accounts: accounts)
      )

    assert content =~ "Couldn't identify"
    assert TestHTTP.calls() == []
  end
end
