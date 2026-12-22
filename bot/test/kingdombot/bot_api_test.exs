defmodule Kingdombot.BotApiTest do
  use ExUnit.Case, async: false

  alias Kingdombot.BotApi

  @secret "test-bot-api-secret-0123456789abcdef"

  setup do
    original = Application.get_env(:kingdombot, :bot_api_secret)
    Application.put_env(:kingdombot, :bot_api_secret, @secret)

    on_exit(fn ->
      if is_nil(original) do
        Application.delete_env(:kingdombot, :bot_api_secret)
      else
        Application.put_env(:kingdombot, :bot_api_secret, original)
      end
    end)

    :ok
  end

  defp sign(timestamp, method, path, discord_id, secret \\ @secret) do
    :crypto.mac(:hmac, :sha256, secret, "#{timestamp}\n#{method}\n#{path}\n#{discord_id}")
    |> Base.encode16(case: :lower)
  end

  test "signed OAuth state round-trips the Discord id and provider" do
    assert {:ok, token} = BotApi.sign_state("123456789012345678", "spotify")

    assert {:ok, %{discord_id: "123456789012345678", provider: "spotify"}} =
             BotApi.verify_state(token)
  end

  test "tampered or malformed state is rejected" do
    assert {:ok, token} = BotApi.sign_state("123456789012345678", "github")
    [body, signature] = String.split(token, ".", parts: 2)
    tampered = body <> "." <> String.reverse(signature)

    assert {:error, :invalid_state} = BotApi.verify_state(tampered)
    assert {:error, :invalid_state} = BotApi.verify_state("not-a-token")
    assert {:error, :invalid_state} = BotApi.verify_state(nil)
  end

  test "expired state is rejected" do
    old_payload = %{"d" => "123", "p" => "spotify", "e" => System.system_time(:second) - 5}
    body = old_payload |> Jason.encode!() |> Base.url_encode64(padding: false)
    signature = :crypto.mac(:hmac, :sha256, @secret, body) |> Base.url_encode64(padding: false)

    assert {:error, :invalid_state} = BotApi.verify_state(body <> "." <> signature)
  end

  test "verify_request accepts a correctly signed Worker request" do
    timestamp = System.system_time(:second)
    path = "/api/bot/users/123456789012345678"
    signature = sign(timestamp, "GET", path, "123456789012345678")

    assert :ok =
             BotApi.verify_request(
               to_string(timestamp),
               signature,
               "GET",
               path,
               "123456789012345678"
             )
  end

  test "verify_request rejects bad signatures, stale timestamps, and missing secrets" do
    timestamp = System.system_time(:second)
    path = "/api/bot/users/123"

    assert {:error, :invalid_signature} =
             BotApi.verify_request(to_string(timestamp), "deadbeef", "GET", path, "123")

    stale = timestamp - 10_000
    stale_sig = sign(stale, "GET", path, "123")

    assert {:error, :invalid_timestamp} =
             BotApi.verify_request(to_string(stale), stale_sig, "GET", path, "123")

    # A signature for another Discord id does not authorize this one.
    other_sig = sign(timestamp, "GET", path, "999")

    assert {:error, :invalid_signature} =
             BotApi.verify_request(to_string(timestamp), other_sig, "GET", path, "123")

    Application.delete_env(:kingdombot, :bot_api_secret)

    assert {:error, :not_configured} =
             BotApi.verify_request(to_string(timestamp), "deadbeef", "GET", path, "123")
  end
end
