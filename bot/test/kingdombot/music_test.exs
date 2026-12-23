defmodule Kingdombot.MusicTest do
  use ExUnit.Case, async: true

  alias Kingdombot.{Accounts, Music, TestHTTP}

  @user_id 1001
  @now 1_000_000
  @token_url "https://accounts.spotify.com/api/token"
  @playing_url "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode"

  setup do
    TestHTTP.reset()

    name = :"accounts_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({Accounts, name: name, file: nil}, id: name)
    start_supervised!(spec)

    %{accounts: name}
  end

  defp link!(accounts, overrides \\ %{}) do
    link =
      Map.merge(
        %{
          account_id: "spotify-user",
          display_name: "Listener",
          access_token: "old-access",
          refresh_token: "old-refresh",
          expires_at: @now + 3600,
          scopes: "user-read-currently-playing",
          linked_at: "2026-12-22T00:00:00Z"
        },
        overrides
      )

    :ok = Accounts.put_link(@user_id, :spotify, link, accounts)
  end

  defp track_payload do
    %{
      "is_playing" => true,
      "progress_ms" => 100,
      "currently_playing_type" => "track",
      "item" => %{
        "id" => "track1",
        "name" => "Track",
        "duration_ms" => 200,
        "external_urls" => %{"spotify" => "https://open.spotify.com/track/track1"},
        "album" => %{"id" => "album1", "name" => "Album", "images" => []},
        "artists" => [%{"id" => "artist1", "name" => "Artist"}]
      }
    }
  end

  test "returns not_linked without calling Spotify when no account is linked", %{
    accounts: accounts
  } do
    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, :not_linked}

    assert TestHTTP.calls() == []
  end

  test "uses a fresh access token without refreshing", %{accounts: accounts} do
    link!(accounts, %{expires_at: @now + 300})
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    assert {:ok, %{type: :track, name: "Track", url: "https://open.spotify.com/track/track1"}} =
             Music.current_playback(@user_id, accounts: accounts, now: @now)

    [call] = TestHTTP.calls()
    assert call.url == @playing_url
    assert {"authorization", "Bearer old-access"} in call.headers
  end

  test "refreshes tokens that are expiring and persists rotated credentials", %{
    accounts: accounts
  } do
    link!(accounts, %{expires_at: @now + 30})

    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{
        "access_token" => "new-access",
        "refresh_token" => "new-refresh",
        "expires_in" => 3600
      }
    })

    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    assert {:ok, %{name: "Track"}} =
             Music.current_playback(@user_id, accounts: accounts, now: @now)

    assert [token_call, playing_call] = TestHTTP.calls()
    assert token_call.url == @token_url
    assert URI.decode_query(token_call.body)["refresh_token"] == "old-refresh"
    assert {"authorization", "Bearer new-access"} in playing_call.headers

    assert {:ok, link} = Accounts.get_link(@user_id, :spotify, accounts)
    assert link.access_token == "new-access"
    assert link.refresh_token == "new-refresh"
    assert link.expires_at == @now + 3600
  end

  test "keeps the existing refresh token when Spotify does not rotate it", %{accounts: accounts} do
    link!(accounts, %{expires_at: @now - 10})

    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{"access_token" => "new-access", "expires_in" => 3600}
    })

    TestHTTP.stub(:get, @playing_url, %{status: 204, body: ""})

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) == :nothing_playing

    assert {:ok, link} = Accounts.get_link(@user_id, :spotify, accounts)
    assert link.access_token == "new-access"
    assert link.refresh_token == "old-refresh"
  end

  test "refreshes and retries once when Spotify rejects an unexpired token", %{accounts: accounts} do
    link!(accounts)

    TestHTTP.stub_sequence(:get, @playing_url, [
      %{status: 401, body: %{"error" => "invalid_token"}},
      %{status: 200, body: track_payload()}
    ])

    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{"access_token" => "retry-access", "expires_in" => 3600}
    })

    assert {:ok, %{name: "Track"}} =
             Music.current_playback(@user_id, accounts: accounts, now: @now)

    urls = Enum.map(TestHTTP.calls(), & &1.url)
    assert urls == [@playing_url, @token_url, @playing_url]

    [_, _, retry_call] = TestHTTP.calls()
    assert {"authorization", "Bearer retry-access"} in retry_call.headers
  end

  test "returns reauth_required and deletes stored tokens when the refresh token is rejected",
       %{accounts: accounts} do
    link!(accounts, %{expires_at: @now - 1})

    TestHTTP.stub(:post, @token_url, %{
      status: 400,
      body: %{"error" => "invalid_grant"}
    })

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, :reauth_required}

    assert Accounts.get_link(@user_id, :spotify, accounts) == :error
  end

  test "returns invalid_client and keeps stored tokens when app credentials are wrong", %{
    accounts: accounts
  } do
    link!(accounts, %{expires_at: @now - 1})

    TestHTTP.stub(:post, @token_url, %{
      status: 400,
      body: %{"error" => "invalid_client"}
    })

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, :invalid_client}

    assert {:ok, _link} = Accounts.get_link(@user_id, :spotify, accounts)
  end

  test "caches successful playback lookups briefly to stay within quota", %{accounts: accounts} do
    cache = :"playback_cache_#{System.unique_integer([:positive])}"

    start_supervised!(
      Supervisor.child_spec({Kingdombot.Accounts.PlaybackCache, name: cache}, id: cache)
    )

    link!(accounts)
    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    opts = [accounts: accounts, now: @now, cache: cache, cache_ttl: 5]

    assert {:ok, %{name: "Track"}} = Music.current_playback(@user_id, opts)
    assert {:ok, %{name: "Track"}} = Music.current_playback(@user_id, opts)
    assert length(TestHTTP.calls()) == 1
  end

  test "propagates quota errors without caching them", %{accounts: accounts} do
    cache = :"playback_cache_#{System.unique_integer([:positive])}"

    start_supervised!(
      Supervisor.child_spec({Kingdombot.Accounts.PlaybackCache, name: cache}, id: cache)
    )

    link!(accounts)

    TestHTTP.stub(:get, @playing_url, %{
      status: 429,
      headers: [{"retry-after", "10"}],
      body: %{"error" => %{"status" => 429, "reason" => "QUOTA_EXCEEDED"}}
    })

    opts = [accounts: accounts, now: @now, cache: cache, cache_ttl: 5]
    assert Music.current_playback(@user_id, opts) == {:error, {:quota_exceeded, 10}}
    assert Music.current_playback(@user_id, opts) == {:error, {:quota_exceeded, 10}}
    assert length(TestHTTP.calls()) == 2
  end

  test "returns reauth_required when an unexpired token is rejected and refresh fails", %{
    accounts: accounts
  } do
    link!(accounts)

    TestHTTP.stub(:get, @playing_url, %{status: 401, body: %{}})
    TestHTTP.stub(:post, @token_url, %{status: 400, body: %{"error" => "invalid_grant"}})

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, :reauth_required}
  end

  test "returns reauth_required when the token is expired and no refresh token is stored", %{
    accounts: accounts
  } do
    link!(accounts, %{expires_at: @now - 1, refresh_token: nil})

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, :reauth_required}

    assert TestHTTP.calls() == []
  end

  test "propagates nothing playing, not shareable, and network errors", %{accounts: accounts} do
    link!(accounts)

    TestHTTP.stub(:get, @playing_url, %{status: 204, body: ""})
    assert Music.current_playback(@user_id, accounts: accounts, now: @now) == :nothing_playing

    TestHTTP.reset()
    link!(accounts, %{expires_at: @now + 3600})

    TestHTTP.stub(:get, @playing_url, %{
      status: 200,
      body: %{"currently_playing_type" => "ad", "item" => %{"name" => "Ad"}}
    })

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) == :not_shareable

    TestHTTP.reset()
    link!(accounts, %{expires_at: @now + 3600})
    TestHTTP.stub(:get, @playing_url, {:error, :timeout})

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, {:network, :timeout}}
  end

  test "recovers when a stale cached refresh token was rotated by another Machine" do
    table = Kingdombot.FakeDatabase.new_table()
    redis = start_supervised!({Kingdombot.TestRedis, []})

    accounts = :"accounts_rotated_#{System.unique_integer([:positive])}"

    start_supervised!(
      Supervisor.child_spec(
        {Accounts,
         store: :postgres,
         db: Kingdombot.FakeDatabase,
         db_server: table,
         redis: redis,
         redis_module: Kingdombot.TestRedis,
         name: accounts},
        id: accounts
      )
    )

    link!(accounts, %{expires_at: @now - 1, refresh_token: "old-refresh"})

    # Warm the shared cache with the old refresh token, then rotate the token
    # in the database as another Machine would during a refresh.
    assert {:ok, _link} = Accounts.get_link(@user_id, :spotify, accounts)
    cache_key = "kingdombot:accounts:#{@user_id}:spotify"
    stale_raw = Kingdombot.TestRedis.data(redis, cache_key)

    assert :ok =
             Accounts.update_link(@user_id, :spotify, %{refresh_token: "new-refresh"}, accounts)

    assert :ok = Kingdombot.TestRedis.set_json(redis, cache_key, stale_raw, 60)

    TestHTTP.stub_sequence(:post, @token_url, [
      %{status: 400, body: %{"error" => "invalid_grant"}},
      %{
        status: 200,
        body: %{
          "access_token" => "fresh-access",
          "refresh_token" => "newer-refresh",
          "expires_in" => 3600
        }
      }
    ])

    TestHTTP.stub(:get, @playing_url, %{status: 200, body: track_payload()})

    assert {:ok, %{name: "Track"}} =
             Music.current_playback(@user_id, accounts: accounts, now: @now)

    token_calls = Enum.filter(TestHTTP.calls(), &(&1.url == @token_url))
    assert length(token_calls) == 2
    assert URI.decode_query(Enum.at(token_calls, 0).body)["refresh_token"] == "old-refresh"
    assert URI.decode_query(Enum.at(token_calls, 1).body)["refresh_token"] == "new-refresh"

    assert {:ok, link} = Accounts.get_link(@user_id, :spotify, accounts, fresh: true)
    assert link.access_token == "fresh-access"
    assert link.refresh_token == "newer-refresh"
  end

  test "keeps the stored tokens when a refresh fails transiently", %{accounts: accounts} do
    link!(accounts, %{expires_at: @now - 1})

    TestHTTP.stub(:post, @token_url, {:error, :timeout})

    assert Music.current_playback(@user_id, accounts: accounts, now: @now) ==
             {:error, {:network, :timeout}}

    assert {:ok, link} = Accounts.get_link(@user_id, :spotify, accounts)
    assert link.access_token == "old-access"
    assert link.refresh_token == "old-refresh"
  end
end
