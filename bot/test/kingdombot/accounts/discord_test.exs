defmodule Kingdombot.Accounts.DiscordTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Accounts.Discord
  alias Kingdombot.TestHTTP

  @token_url "https://discord.com/api/oauth2/token"
  @user_url "https://discord.com/api/users/@me"

  setup do
    TestHTTP.reset()
    :ok
  end

  test "builds a Discord authorize URL with the identify scope" do
    {:ok, url} = Discord.authorize_url("discord-state")
    %URI{query: query} = URI.parse(url)
    params = URI.decode_query(query)

    assert String.starts_with?(url, "https://discord.com/oauth2/authorize?")
    assert params["client_id"] == "test-discord-client-id"
    assert params["response_type"] == "code"
    assert params["scope"] == "identify"
    assert params["redirect_uri"] == "https://discordbot.acw.rest/auth/discord/callback"
    assert params["state"] == "discord-state"
  end

  test "reports not configured without credentials" do
    refute Discord.configured?(client_id: nil, client_secret: "secret")

    assert Discord.authorize_url("state", client_id: nil, client_secret: nil) ==
             {:error, :not_configured}

    assert Discord.fetch_user_from_code("code", client_id: nil, client_secret: nil) ==
             {:error, :not_configured}
  end

  test "exchanges the code and fetches the Discord profile" do
    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{
        "access_token" => "discord-access",
        "token_type" => "Bearer",
        "expires_in" => 604_800
      }
    })

    TestHTTP.stub(:get, @user_url, %{
      status: 200,
      body: %{
        "id" => "123456789012345678",
        "username" => "alice",
        "global_name" => "Alice",
        "avatar" => "abc123"
      }
    })

    assert {:ok, user} = Discord.fetch_user_from_code("discord-code")

    assert user == %{
             id: "123456789012345678",
             username: "alice",
             display_name: "Alice",
             avatar_url:
               "https://cdn.discordapp.com/avatars/123456789012345678/abc123.png?size=64"
           }

    [token_call, user_call] = TestHTTP.calls()

    assert URI.decode_query(token_call.body) == %{
             "client_id" => "test-discord-client-id",
             "client_secret" => "test-discord-client-secret",
             "grant_type" => "authorization_code",
             "code" => "discord-code",
             "redirect_uri" => "https://discordbot.acw.rest/auth/discord/callback"
           }

    assert {"authorization", "Bearer discord-access"} in user_call.headers
  end

  test "builds default and animated avatar URLs and falls back to username" do
    TestHTTP.stub(:post, @token_url, %{status: 200, body: %{"access_token" => "access"}})

    TestHTTP.stub(:get, @user_url, %{
      status: 200,
      body: %{"id" => "0", "username" => "legacy-user", "global_name" => nil, "avatar" => nil}
    })

    assert {:ok, user} = Discord.fetch_user_from_code("code")
    assert user.display_name == "legacy-user"
    assert user.avatar_url == "https://cdn.discordapp.com/embed/avatars/0.png"

    TestHTTP.reset()
    TestHTTP.stub(:post, @token_url, %{status: 200, body: %{"access_token" => "access"}})

    TestHTTP.stub(:get, @user_url, %{
      status: 200,
      body: %{"id" => "10", "username" => "animated", "avatar" => "a_123"}
    })

    assert {:ok, user} = Discord.fetch_user_from_code("code")
    assert user.avatar_url == "https://cdn.discordapp.com/avatars/10/a_123.gif?size=64"
  end

  test "handles token and profile errors" do
    TestHTTP.stub(:post, @token_url, %{
      status: 400,
      body: %{"error" => "invalid_grant", "error_description" => "detail"}
    })

    assert Discord.fetch_user_from_code("bad") == {:error, :invalid_grant}

    TestHTTP.reset()
    TestHTTP.stub(:post, @token_url, %{status: 200, body: %{"access_token" => "access"}})
    TestHTTP.stub(:get, @user_url, %{status: 401, body: %{}})
    assert Discord.fetch_user_from_code("code") == {:error, :unauthorized}

    TestHTTP.reset()
    TestHTTP.stub(:post, @token_url, %{status: 200, body: %{"access_token" => "access"}})
    TestHTTP.stub(:get, @user_url, %{status: 200, body: %{"id" => "1"}})
    assert Discord.fetch_user_from_code("code") == {:error, :invalid_profile_response}
  end
end
