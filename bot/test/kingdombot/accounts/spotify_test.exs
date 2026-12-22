defmodule Kingdombot.Accounts.SpotifyTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Accounts.Spotify
  alias Kingdombot.TestHTTP

  @token_url "https://accounts.spotify.com/api/token"
  @profile_url "https://api.spotify.com/v1/me"
  @playing_url "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode"

  setup do
    TestHTTP.reset()
    :ok
  end

  defp authorize_params(opts \\ []) do
    {:ok, url} = Spotify.authorize_url("state-123", opts)
    %URI{query: query} = URI.parse(url)
    {url, URI.decode_query(query)}
  end

  defp playing_payload(overrides \\ %{}) do
    Map.merge(
      %{
        "is_playing" => true,
        "progress_ms" => 12_345,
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
            "images" => [
              %{"url" => "https://i.scdn.co/image/large.jpg", "width" => 640},
              %{"url" => "https://i.scdn.co/image/small.jpg", "width" => 64}
            ]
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
      },
      overrides
    )
  end

  describe "configuration and authorize URL" do
    test "builds a Spotify authorize URL with the minimal scope and callback" do
      {url, params} = authorize_params()

      assert String.starts_with?(url, "https://accounts.spotify.com/authorize?")
      assert params["client_id"] == "test-spotify-client-id"
      assert params["response_type"] == "code"
      assert params["redirect_uri"] == "https://discordbot.acw.rest/auth/spotify/callback"
      assert params["scope"] == "user-read-currently-playing"
      assert params["state"] == "state-123"
    end

    test "reports not configured when credentials are missing" do
      refute Spotify.configured?(client_id: nil, client_secret: nil)
      refute Spotify.configured?(client_id: "id", client_secret: nil)
      refute Spotify.configured?(client_id: "", client_secret: "secret")
      assert Spotify.configured?()

      assert Spotify.authorize_url("state", client_id: nil, client_secret: nil) ==
               {:error, :not_configured}
    end
  end

  describe "OAuth connect" do
    test "exchanges the code, fetches the profile, and returns a link" do
      TestHTTP.stub(:post, @token_url, %{
        status: 200,
        body: %{
          "access_token" => "sp-access",
          "refresh_token" => "sp-refresh",
          "expires_in" => 3600,
          "scope" => "user-read-currently-playing",
          "token_type" => "Bearer"
        }
      })

      TestHTTP.stub(:get, @profile_url, %{
        status: 200,
        body: %{"id" => "spotify-user", "display_name" => "Music Fan"}
      })

      before = System.system_time(:second)
      assert {:ok, link} = Spotify.connect("auth-code")
      after_connect = System.system_time(:second)

      assert link.account_id == "spotify-user"
      assert link.display_name == "Music Fan"
      assert link.access_token == "sp-access"
      assert link.refresh_token == "sp-refresh"
      assert link.scopes == "user-read-currently-playing"
      assert link.expires_at >= before + 3600 and link.expires_at <= after_connect + 3600
      assert is_binary(link.linked_at)

      [token_call, profile_call] = TestHTTP.calls()

      assert token_call.method == :post
      assert token_call.url == @token_url

      assert {"authorization", "Basic " <> encoded} =
               List.keyfind(token_call.headers, "authorization", 0)

      assert Base.decode64!(encoded) == "test-spotify-client-id:test-spotify-client-secret"

      assert URI.decode_query(token_call.body) == %{
               "grant_type" => "authorization_code",
               "code" => "auth-code",
               "redirect_uri" => "https://discordbot.acw.rest/auth/spotify/callback"
             }

      assert profile_call.method == :get
      assert {"authorization", "Bearer sp-access"} in profile_call.headers
    end

    test "surfaces invalid_grant without leaking the token response" do
      TestHTTP.stub(:post, @token_url, %{
        status: 400,
        body: %{"error" => "invalid_grant", "error_description" => "sensitive detail"}
      })

      assert Spotify.connect("bad-code") == {:error, :invalid_grant}
    end

    test "requires a refresh token during the code exchange" do
      TestHTTP.stub(:post, @token_url, %{
        status: 200,
        body: %{"access_token" => "sp-access", "expires_in" => 3600}
      })

      assert Spotify.connect("auth-code") == {:error, :missing_refresh_token}
    end

    test "wraps network failures" do
      TestHTTP.stub(:post, @token_url, {:error, :timeout})
      assert Spotify.connect("auth-code") == {:error, {:network, :timeout}}
    end

    test "prefers account_id when present" do
      TestHTTP.stub(:post, @token_url, %{
        status: 200,
        body: %{
          "access_token" => "sp-access",
          "refresh_token" => "sp-refresh",
          "expires_in" => 3600
        }
      })

      TestHTTP.stub(:get, @profile_url, %{
        status: 200,
        body: %{"account_id" => "stable-account", "id" => "legacy-id", "display_name" => "Fan"}
      })

      assert {:ok, %{account_id: "stable-account", display_name: "Fan"}} = Spotify.connect("code")
    end
  end

  describe "token refresh" do
    test "supports rotated and non-rotated refresh tokens" do
      TestHTTP.stub(:post, @token_url, %{
        status: 200,
        body: %{
          "access_token" => "new-access",
          "expires_in" => 3600,
          "refresh_token" => "new-refresh"
        }
      })

      assert {:ok, %{access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600}} =
               Spotify.refresh_access_token("old-refresh")

      [call] = TestHTTP.calls()

      assert URI.decode_query(call.body) == %{
               "grant_type" => "refresh_token",
               "refresh_token" => "old-refresh"
             }

      TestHTTP.reset()

      TestHTTP.stub(:post, @token_url, %{
        status: 200,
        body: %{"access_token" => "another-access", "expires_in" => 1800}
      })

      assert {:ok, %{access_token: "another-access", refresh_token: nil, expires_in: 1800}} =
               Spotify.refresh_access_token("old-refresh")
    end

    test "returns invalid_grant for expired or revoked refresh tokens" do
      TestHTTP.stub(:post, @token_url, %{
        status: 400,
        body: %{"error" => "invalid_grant"}
      })

      assert Spotify.refresh_access_token("revoked") == {:error, :invalid_grant}
    end
  end

  describe "currently playing" do
    test "normalizes a track with album art and artists" do
      TestHTTP.stub(:get, @playing_url, %{status: 200, body: playing_payload()})

      assert {:ok, playback} = Spotify.currently_playing("token")

      assert playback == %{
               type: :track,
               name: "Song Title",
               url: "https://open.spotify.com/track/track123",
               image_url: "https://i.scdn.co/image/large.jpg",
               album: %{
                 name: "Album Name",
                 url: "https://open.spotify.com/album/album456",
                 image_url: "https://i.scdn.co/image/large.jpg"
               },
               artists: [
                 %{name: "Artist One", url: "https://open.spotify.com/artist/artist1"},
                 %{name: "Artist Two", url: "https://open.spotify.com/artist/artist2"}
               ],
               progress_ms: 12_345,
               duration_ms: 180_000,
               is_playing: true
             }

      [call] = TestHTTP.calls()
      assert {"authorization", "Bearer token"} in call.headers
    end

    test "falls back to constructed Spotify URLs when external_urls is missing" do
      base = playing_payload()

      item =
        base["item"]
        |> Map.delete("external_urls")
        |> Map.update!("album", &Map.delete(&1, "external_urls"))
        |> Map.update!("artists", fn artists ->
          Enum.map(artists, &Map.delete(&1, "external_urls"))
        end)

      TestHTTP.stub(:get, @playing_url, %{status: 200, body: Map.put(base, "item", item)})

      assert {:ok, playback} = Spotify.currently_playing("token")
      assert playback.url == "https://open.spotify.com/track/track123"
      assert playback.album.url == "https://open.spotify.com/album/album456"

      assert Enum.map(playback.artists, & &1.url) == [
               "https://open.spotify.com/artist/artist1",
               "https://open.spotify.com/artist/artist2"
             ]
    end

    test "returns nothing playing for 204 and empty 200 bodies" do
      TestHTTP.stub(:get, @playing_url, %{status: 204, body: ""})
      assert Spotify.currently_playing("token") == :nothing_playing

      TestHTTP.reset()
      TestHTTP.stub(:get, @playing_url, %{status: 200, body: ""})
      assert Spotify.currently_playing("token") == :nothing_playing
    end

    test "normalizes podcast episodes" do
      payload = %{
        "is_playing" => true,
        "progress_ms" => 42,
        "currently_playing_type" => "episode",
        "item" => %{
          "id" => "episode123",
          "name" => "Episode Name",
          "duration_ms" => 600_000,
          "external_urls" => %{"spotify" => "https://open.spotify.com/episode/episode123"},
          "images" => [%{"url" => "https://i.scdn.co/image/episode.jpg"}],
          "show" => %{
            "name" => "Show",
            "images" => [%{"url" => "https://i.scdn.co/image/show.jpg"}]
          }
        }
      }

      TestHTTP.stub(:get, @playing_url, %{status: 200, body: payload})

      assert {:ok, playback} = Spotify.currently_playing("token")
      assert playback.type == :episode
      assert playback.name == "Episode Name"
      assert playback.url == "https://open.spotify.com/episode/episode123"
      assert playback.image_url == "https://i.scdn.co/image/episode.jpg"
      assert playback.album == nil
      assert playback.artists == []
    end

    test "rejects ads, local files, and unsupported items" do
      for payload <- [
            %{"currently_playing_type" => "ad", "item" => %{"name" => "Ad"}},
            %{"currently_playing_type" => "unknown", "item" => %{"name" => "?"}},
            update_in(playing_payload(), ["item", "is_local"], fn _ -> true end),
            update_in(playing_payload(), ["item"], fn item ->
              Map.delete(item, "id") |> Map.delete("external_urls")
            end)
          ] do
        TestHTTP.reset()
        TestHTTP.stub(:get, @playing_url, %{status: 200, body: payload})
        assert Spotify.currently_playing("token") == :not_shareable
      end
    end

    test "returns errors for 401, 403, malformed JSON, and HTTP failures" do
      TestHTTP.stub(:get, @playing_url, %{status: 401, body: %{"error" => "invalid_token"}})
      assert Spotify.currently_playing("token") == {:error, :unauthorized}

      TestHTTP.reset()
      TestHTTP.stub(:get, @playing_url, %{status: 403, body: %{"error" => %{"status" => 403}}})
      assert Spotify.currently_playing("token") == {:error, :forbidden}

      TestHTTP.reset()
      TestHTTP.stub(:get, @playing_url, %{status: 200, body: "not json"})
      assert Spotify.currently_playing("token") == {:error, :invalid_json}

      TestHTTP.reset()
      TestHTTP.stub(:get, @playing_url, %{status: 503, body: ""})
      assert Spotify.currently_playing("token") == {:error, {:http_error, 503}}

      TestHTTP.reset()
      TestHTTP.stub(:get, @playing_url, {:error, :econnrefused})
      assert Spotify.currently_playing("token") == {:error, {:network, :econnrefused}}
    end
  end

  describe "rate limits, quotas, and permission errors" do
    test "stops on 429 QUOTA_EXCEEDED and reports Retry-After without retrying" do
      TestHTTP.stub(:get, @playing_url, %{
        status: 429,
        headers: [{"Retry-After", "120"}],
        body: %{
          "error" => %{
            "status" => 429,
            "message" => "Too many requests",
            "reason" => "QUOTA_EXCEEDED"
          }
        }
      })

      assert Spotify.currently_playing("token") == {:error, {:quota_exceeded, 120}}
      assert length(TestHTTP.calls()) == 1
    end

    test "waits for Retry-After and retries rate limits a limited number of times" do
      parent = self()

      TestHTTP.stub_sequence(:get, @playing_url, [
        %{
          status: 429,
          headers: %{"retry-after" => "1"},
          body: %{"error" => %{"status" => 429, "message" => "Too many requests"}}
        },
        %{status: 200, body: playing_payload()}
      ])

      assert {:ok, %{name: "Song Title"}} =
               Spotify.currently_playing("token",
                 sleep: fn ms -> send(parent, {:slept, ms}) end,
                 retry_budget_ms: 5_000
               )

      assert_received {:slept, 1_000}
      assert length(TestHTTP.calls()) == 2
    end

    test "gives up when Retry-After exceeds the retry budget" do
      TestHTTP.stub(:get, @playing_url, %{
        status: 429,
        headers: [{"retry-after", "1"}],
        body: %{"error" => %{"status" => 429, "message" => "Too many requests"}}
      })

      assert Spotify.currently_playing("token",
               sleep: fn _ms -> flunk("should not sleep") end,
               retry_budget_ms: 0
             ) == {:error, {:rate_limited, 1}}

      assert length(TestHTTP.calls()) == 1
    end

    test "caps rate-limit retries" do
      rate_limited = %{
        status: 429,
        headers: [{"retry-after", "0"}],
        body: %{"error" => %{"status" => 429, "message" => "Too many requests"}}
      }

      TestHTTP.stub_sequence(:get, @playing_url, [rate_limited, rate_limited, rate_limited])

      assert Spotify.currently_playing("token",
               max_rate_limit_retries: 1,
               sleep: fn _ms -> :ok end
             ) == {:error, {:rate_limited, 0}}

      assert length(TestHTTP.calls()) == 2
    end

    test "maps profile 403 and token errors" do
      TestHTTP.stub(:get, @profile_url, %{
        status: 403,
        body: %{"error" => %{"status" => 403, "message" => "Forbidden"}}
      })

      assert Spotify.fetch_profile("token") == {:error, :forbidden}

      TestHTTP.reset()

      TestHTTP.stub(:post, @token_url, %{
        status: 400,
        body: %{"error" => "invalid_client", "error_description" => "bad secret"}
      })

      assert Spotify.refresh_access_token("refresh") == {:error, :invalid_client}

      TestHTTP.reset()

      TestHTTP.stub(:post, @token_url, %{
        status: 429,
        headers: [{"retry-after", "5"}],
        body: %{"error" => "rate_limited"}
      })

      assert Spotify.exchange_code("code") == {:error, {:rate_limited, 5}}
    end
  end
end
