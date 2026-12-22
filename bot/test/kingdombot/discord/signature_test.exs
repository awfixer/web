defmodule Kingdombot.Discord.SignatureTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.Signature
  alias Kingdombot.TestDiscord

  test "accepts a valid signature over timestamp and body" do
    body = ~s({"type":1})
    {timestamp, signature} = TestDiscord.sign(body)

    assert Signature.valid?(TestDiscord.public_key_hex(), timestamp, body, signature)
  end

  test "accepts uppercase hex" do
    body = ~s({"type":1})
    {timestamp, signature} = TestDiscord.sign(body)

    assert Signature.valid?(
             String.upcase(TestDiscord.public_key_hex()),
             timestamp,
             body,
             String.upcase(signature)
           )
  end

  test "rejects a modified body" do
    body = ~s({"type":1})
    {timestamp, signature} = TestDiscord.sign(body)

    refute Signature.valid?(TestDiscord.public_key_hex(), timestamp, ~s({"type":2}), signature)
  end

  test "rejects a modified timestamp" do
    body = ~s({"type":1})
    {_timestamp, signature} = TestDiscord.sign(body)

    refute Signature.valid?(TestDiscord.public_key_hex(), "1700000001", body, signature)
  end

  test "rejects a signature from another key" do
    {other_public_key, _other_private_key} = :crypto.generate_key(:eddsa, :ed25519)
    body = ~s({"type":1})
    {timestamp, signature} = TestDiscord.sign(body)

    refute Signature.valid?(
             Base.encode16(other_public_key, case: :lower),
             timestamp,
             body,
             signature
           )
  end

  test "rejects missing and malformed values" do
    body = ~s({"type":1})
    {timestamp, signature} = TestDiscord.sign(body)

    refute Signature.valid?(nil, timestamp, body, signature)
    refute Signature.valid?(TestDiscord.public_key_hex(), nil, body, signature)
    refute Signature.valid?(TestDiscord.public_key_hex(), timestamp, body, nil)
    refute Signature.valid?("not-hex", timestamp, body, signature)
    refute Signature.valid?(TestDiscord.public_key_hex(), timestamp, body, "abcd")
  end
end
