defmodule Kingdombot.HTTPTest do
  use ExUnit.Case, async: true

  alias Kingdombot.{HTTP, TestHTTP}

  setup do
    TestHTTP.reset()
    :ok
  end

  test "get delegates to the configured adapter and records only safe request fields" do
    TestHTTP.stub(:get, "https://api.example.test/v1/items", %{status: 200, body: %{"ok" => true}})

    assert {:ok, %{status: 200, body: body}} =
             HTTP.get("https://api.example.test/v1/items", [{"authorization", "Bearer secret"}])

    assert Jason.decode!(body) == %{"ok" => true}

    assert [
             %{
               method: :get,
               url: "https://api.example.test/v1/items",
               headers: [{"authorization", "Bearer secret"}],
               body: nil
             }
           ] = TestHTTP.calls()
  end

  test "post_form encodes fields and sets the form content type" do
    TestHTTP.stub(:post, "https://accounts.example.test/token", %{status: 200, body: %{}})

    assert {:ok, %{status: 200}} =
             HTTP.post_form(
               "https://accounts.example.test/token",
               [{"accept", "application/json"}],
               %{grant_type: "refresh_token", refresh_token: "abc def"},
               timeout: 123
             )

    assert [
             %{
               method: :post,
               body: body,
               headers: headers,
               opts: opts
             }
           ] = TestHTTP.calls()

    assert URI.decode_query(body) == %{
             "grant_type" => "refresh_token",
             "refresh_token" => "abc def"
           }

    assert {"content-type", "application/x-www-form-urlencoded"} in headers
    assert {"accept", "application/json"} in headers
    assert opts[:timeout] == 123
  end

  test "propagates adapter errors" do
    TestHTTP.stub(:get, "https://api.example.test/fail", {:error, :timeout})
    assert HTTP.get("https://api.example.test/fail") == {:error, :timeout}
  end
end
