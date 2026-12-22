defmodule Kingdombot.TestDiscord do
  @moduledoc false

  # Test-only Ed25519 keypair. The matching public key lives in config/test.exs.
  @private_key_hex "1a52aed7b3c3477fabf3ba9746e9039e9e8eea51dee3ffe391554970c82546b2"
  @public_key_hex "ad3ecf4cda05d4856dd9a068290baf3faf4fc78ccee080dfd713bf59b17e7f62"

  def public_key_hex, do: @public_key_hex

  def sign(body, timestamp \\ "1700000000") when is_binary(body) do
    private_key = Base.decode16!(@private_key_hex, case: :lower)
    signature = :crypto.sign(:eddsa, :none, timestamp <> body, [private_key, :ed25519])
    {timestamp, Base.encode16(signature, case: :lower)}
  end
end
