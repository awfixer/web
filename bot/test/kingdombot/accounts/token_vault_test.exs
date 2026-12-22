defmodule Kingdombot.Accounts.TokenVaultTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Accounts.TokenVault

  test "encrypts and decrypts tokens with randomized ciphertext" do
    {:ok, first} = TokenVault.encrypt("refresh-token-value")
    {:ok, second} = TokenVault.encrypt("refresh-token-value")

    assert String.starts_with?(first, "enc:v1:")
    assert String.starts_with?(second, "enc:v1:")
    refute first == second
    refute first =~ "refresh-token-value"
    assert TokenVault.decrypt(first) == {:ok, "refresh-token-value"}
    assert TokenVault.decrypt(second) == {:ok, "refresh-token-value"}
  end

  test "handles unicode and empty strings" do
    {:ok, encrypted} = TokenVault.encrypt("tökén-🎵")
    assert TokenVault.decrypt(encrypted) == {:ok, "tökén-🎵"}
    {:ok, empty} = TokenVault.encrypt("")
    assert TokenVault.decrypt(empty) == {:ok, ""}
  end

  test "rejects tampered and malformed ciphertext" do
    {:ok, encrypted} = TokenVault.encrypt("secret-token")
    "enc:v1:" <> encoded = encrypted

    <<first::binary-size(4), _rest::binary>> = encoded
    tampered = "enc:v1:" <> first <> String.reverse(String.slice(encoded, 4..-1//1))

    refute TokenVault.decrypt(tampered) == {:ok, "secret-token"}
    assert TokenVault.decrypt("enc:v1:not-base64") == :error
    assert TokenVault.decrypt("enc:v1:") == :error
    assert TokenVault.decrypt("plain-token") == :error
    assert TokenVault.decrypt(nil) == :error
  end
end
