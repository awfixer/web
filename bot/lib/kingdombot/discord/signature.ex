defmodule Kingdombot.Discord.Signature do
  @moduledoc """
  Verifies Discord HTTP interaction request signatures.

  Discord signs every interaction request with Ed25519 over the concatenation of
  the `X-Signature-Timestamp` header and the exact raw request body.
  """

  @public_key_size 32
  @signature_size 64

  @doc """
  Returns true when `signature_hex` is a valid Ed25519 signature over
  `timestamp <> body` for `public_key_hex`.

  Missing, malformed, or wrong-length values return false.
  """
  @spec valid?(String.t() | nil, String.t() | nil, binary(), String.t() | nil) :: boolean()
  def valid?(public_key_hex, timestamp, body, signature_hex)
      when is_binary(public_key_hex) and is_binary(timestamp) and is_binary(body) and
             is_binary(signature_hex) do
    with {:ok, public_key} <- decode_hex(public_key_hex, @public_key_size),
         {:ok, signature} <- decode_hex(signature_hex, @signature_size) do
      verify(public_key, timestamp <> body, signature)
    else
      _ -> false
    end
  end

  def valid?(_public_key_hex, _timestamp, _body, _signature_hex), do: false

  defp verify(public_key, message, signature) do
    :crypto.verify(:eddsa, :none, message, signature, [public_key, :ed25519])
  rescue
    _ -> false
  catch
    _, _ -> false
  end

  defp decode_hex(hex, expected_size) do
    case Base.decode16(hex, case: :mixed) do
      {:ok, binary} when byte_size(binary) == expected_size -> {:ok, binary}
      _ -> :error
    end
  end
end
