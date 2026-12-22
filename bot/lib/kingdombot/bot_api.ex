defmodule Kingdombot.BotApi do
  @moduledoc """
  Shared secrets and signed state tokens for the bot-owned API and OAuth
  flows.

  The dashboard Worker on Cloudflare signs every `/api/bot/*` request with
  `BOT_API_SECRET` (HMAC-SHA256 over timestamp, method, path, and Discord user
  id). OAuth state tokens are stateless and HMAC-signed so the callback does
  not depend on a browser session on the Fly origin.
  """

  @state_ttl_seconds 600
  @timestamp_tolerance_seconds 300

  @spec api_secret() :: String.t() | nil
  def api_secret do
    case Application.get_env(:kingdombot, :bot_api_secret) do
      value when is_binary(value) and value != "" -> value
      _other -> nil
    end
  end

  @spec state_secret() :: String.t() | nil
  def state_secret do
    api_secret() || endpoint_secret_key_base()
  end

  @spec sign_state(String.t(), String.t()) :: {:ok, String.t()} | {:error, :not_configured}
  def sign_state(discord_id, provider)
      when is_binary(discord_id) and is_binary(provider) do
    case state_secret() do
      nil ->
        {:error, :not_configured}

      secret ->
        payload = %{
          "d" => discord_id,
          "p" => provider,
          "e" => System.system_time(:second) + @state_ttl_seconds,
          "n" => Base.url_encode64(:crypto.strong_rand_bytes(12), padding: false)
        }

        body = payload |> Jason.encode!() |> Base.url_encode64(padding: false)
        signature = sign(secret, body)
        {:ok, body <> "." <> signature}
    end
  end

  @spec verify_state(term()) ::
          {:ok, %{discord_id: String.t(), provider: String.t()}} | {:error, :invalid_state}
  def verify_state(token) when is_binary(token) do
    with [body, signature] <- String.split(token, ".", parts: 2),
         secret when is_binary(secret) <- state_secret(),
         true <- Plug.Crypto.secure_compare(sign(secret, body), signature),
         {:ok, json} <- Base.url_decode64(body, padding: false),
         {:ok, %{"d" => discord_id, "p" => provider, "e" => expires_at}} <-
           Jason.decode(json),
         true <- is_binary(discord_id) and discord_id != "",
         true <- is_binary(provider) and provider != "",
         true <- is_integer(expires_at) and expires_at >= System.system_time(:second) do
      {:ok, %{discord_id: discord_id, provider: provider}}
    else
      _other -> {:error, :invalid_state}
    end
  end

  def verify_state(_token), do: {:error, :invalid_state}

  @doc """
  Verifies the Worker's HMAC envelope:
    HMAC-SHA256(secret, "<timestamp>\\n<method>\\n<path>\\n<discord_id>")
  """
  @spec verify_request(String.t() | nil, String.t() | nil, String.t(), String.t(), String.t()) ::
          :ok | {:error, :not_configured | :invalid_timestamp | :invalid_signature}
  def verify_request(timestamp, signature, method, path, discord_id) do
    with secret when is_binary(secret) <- api_secret(),
         {ts, ""} when ts > 0 <- Integer.parse(to_string(timestamp)),
         true <- abs(System.system_time(:second) - ts) <= @timestamp_tolerance_seconds,
         sig when is_binary(sig) <- signature do
      message = "#{timestamp}\n#{method}\n#{path}\n#{discord_id}"
      expected = :crypto.mac(:hmac, :sha256, secret, message) |> Base.encode16(case: :lower)

      if Plug.Crypto.secure_compare(expected, String.downcase(sig)) do
        :ok
      else
        {:error, :invalid_signature}
      end
    else
      nil -> {:error, :not_configured}
      :error -> {:error, :invalid_timestamp}
      false -> {:error, :invalid_timestamp}
      _other -> {:error, :invalid_signature}
    end
  end

  defp sign(secret, body) do
    :crypto.mac(:hmac, :sha256, secret, body)
    |> Base.url_encode64(padding: false)
  end

  defp endpoint_secret_key_base do
    case Application.get_env(:kingdombot, KingdombotWeb.Endpoint) do
      config when is_list(config) ->
        case Keyword.get(config, :secret_key_base) do
          value when is_binary(value) and value != "" -> value
          _other -> nil
        end

      _other ->
        nil
    end
  end
end
