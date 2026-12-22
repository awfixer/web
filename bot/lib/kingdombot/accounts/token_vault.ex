defmodule Kingdombot.Accounts.TokenVault do
  @moduledoc """
  Encrypts linked-account OAuth tokens at rest with AES-256-GCM.

  The key is derived from the endpoint's `secret_key_base`, so tokens on the
  Fly volume are unreadable without the app secret. Rotating `SECRET_KEY_BASE`
  (or losing the volume) requires users to relink their accounts.
  """

  @prefix "enc:v1:"
  @aad "kingdombot:linked-account-token:v1"

  @spec encrypt(String.t()) :: {:ok, String.t()} | {:error, :no_key}
  def encrypt(plaintext) when is_binary(plaintext) do
    with {:ok, key} <- key() do
      iv = :crypto.strong_rand_bytes(12)

      {ciphertext, tag} =
        :crypto.crypto_one_time_aead(:aes_256_gcm, key, iv, plaintext, @aad, true)

      token =
        @prefix <>
          Base.url_encode64(iv <> tag <> ciphertext, padding: false)

      {:ok, token}
    end
  end

  @spec decrypt(term()) :: {:ok, String.t()} | :error
  def decrypt(@prefix <> encoded) do
    with {:ok, raw} <- Base.url_decode64(encoded, padding: false),
         <<iv::binary-size(12), tag::binary-size(16), ciphertext::binary>> <- raw,
         {:ok, key} <- key(),
         plaintext when is_binary(plaintext) <-
           :crypto.crypto_one_time_aead(:aes_256_gcm, key, iv, ciphertext, @aad, tag, false) do
      {:ok, plaintext}
    else
      _ -> :error
    end
  end

  def decrypt(_other), do: :error

  defp key do
    endpoint_config = Application.get_env(:kingdombot, KingdombotWeb.Endpoint, [])

    secret_key_base =
      case endpoint_config do
        config when is_list(config) -> Keyword.get(config, :secret_key_base)
        config when is_map(config) -> Map.get(config, :secret_key_base)
        _other -> nil
      end

    if is_binary(secret_key_base) and byte_size(secret_key_base) >= 32 do
      {:ok, :crypto.hash(:sha256, "kingdombot:linked-account-tokens:v1:" <> secret_key_base)}
    else
      {:error, :no_key}
    end
  end
end
