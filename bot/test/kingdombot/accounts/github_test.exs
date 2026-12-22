defmodule Kingdombot.Accounts.GitHubTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Accounts.GitHub
  alias Kingdombot.TestHTTP

  @token_url "https://github.com/login/oauth/access_token"
  @profile_url "https://api.github.com/user"

  setup do
    TestHTTP.reset()
    :ok
  end

  defp authorize_params do
    {:ok, url} = GitHub.authorize_url("state-456")
    %URI{query: query} = URI.parse(url)
    {url, URI.decode_query(query)}
  end

  test "builds a GitHub authorize URL" do
    {url, params} = authorize_params()

    assert String.starts_with?(url, "https://github.com/login/oauth/authorize?")
    assert params["client_id"] == "test-github-client-id"
    assert params["redirect_uri"] == "https://discordbot.acw.rest/auth/github/callback"
    assert params["scope"] == "read:user"
    assert params["state"] == "state-456"
  end

  test "reports not configured without credentials" do
    refute GitHub.configured?(client_id: nil, client_secret: "secret")

    assert GitHub.authorize_url("state", client_id: nil, client_secret: nil) ==
             {:error, :not_configured}

    assert GitHub.connect("code", client_id: nil, client_secret: nil) == {:error, :not_configured}
  end

  test "exchanges the code and fetches the GitHub profile" do
    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{"access_token" => "gho_token", "token_type" => "bearer", "scope" => "read:user"}
    })

    TestHTTP.stub(:get, @profile_url, %{
      status: 200,
      body: %{
        "id" => 42,
        "login" => "octocat",
        "name" => "The Octocat",
        "avatar_url" => "https://avatars.githubusercontent.com/u/42",
        "html_url" => "https://github.com/octocat"
      }
    })

    assert {:ok, link} = GitHub.connect("gh-code")

    assert link.account_id == "42"
    assert link.login == "octocat"
    assert link.name == "The Octocat"
    assert link.avatar_url == "https://avatars.githubusercontent.com/u/42"
    assert link.profile_url == "https://github.com/octocat"
    assert link.access_token == "gho_token"
    assert link.refresh_token == nil
    assert link.expires_at == nil
    assert link.scopes == "read:user"

    [token_call, profile_call] = TestHTTP.calls()
    assert token_call.method == :post
    assert {"accept", "application/json"} in token_call.headers

    assert URI.decode_query(token_call.body) == %{
             "client_id" => "test-github-client-id",
             "client_secret" => "test-github-client-secret",
             "code" => "gh-code",
             "redirect_uri" => "https://discordbot.acw.rest/auth/github/callback"
           }

    assert {"authorization", "Bearer gho_token"} in profile_call.headers
    assert {"accept", "application/vnd.github+json"} in profile_call.headers
    assert {"x-github-api-version", "2022-11-28"} in profile_call.headers
    assert {"user-agent", "Kingdombot/0.1"} in profile_call.headers
  end

  test "handles expiring-token responses" do
    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{
        "access_token" => "gho_token",
        "refresh_token" => "ghr_refresh",
        "expires_in" => 28_800,
        "scope" => "read:user"
      }
    })

    TestHTTP.stub(:get, @profile_url, %{
      status: 200,
      body: %{"id" => 42, "login" => "octocat"}
    })

    before = System.system_time(:second)
    assert {:ok, link} = GitHub.connect("code")
    assert link.refresh_token == "ghr_refresh"
    assert link.expires_at >= before + 28_800
    assert link.name == "octocat"
    assert link.profile_url == "https://github.com/octocat"
  end

  test "returns OAuth errors from the token endpoint" do
    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{"error" => "bad_verification_code", "error_description" => "secret detail"}
    })

    assert GitHub.connect("bad") == {:error, {:oauth_error, 200, "bad_verification_code"}}
  end

  test "returns errors from the profile endpoint" do
    TestHTTP.stub(:post, @token_url, %{
      status: 200,
      body: %{"access_token" => "gho_token"}
    })

    TestHTTP.stub(:get, @profile_url, %{status: 401, body: %{"message" => "Bad credentials"}})
    assert GitHub.connect("code") == {:error, :unauthorized}

    TestHTTP.reset()
    TestHTTP.stub(:post, @token_url, %{status: 200, body: %{"access_token" => "gho_token"}})
    TestHTTP.stub(:get, @profile_url, %{status: 200, body: %{"message" => "missing login"}})
    assert GitHub.connect("code") == {:error, :invalid_profile_response}

    TestHTTP.reset()
    TestHTTP.stub(:post, @token_url, {:error, :timeout})
    assert GitHub.connect("code") == {:error, {:network, :timeout}}
  end
end
