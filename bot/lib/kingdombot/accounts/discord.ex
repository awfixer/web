defmodule Kingdombot.Accounts.Discord do
  @moduledoc """
  Discord OAuth 2.0 (`identify` scope) client used for dashboard sign-in.

  Only the profile (ID, username, display name, avatar URL) is kept; Discord
  access tokens are discarded after the profile is fetched.
  """

  alias Kingdombot.Accounts.OAuth
  alias Kingdombot.HTTP

  @authorize_url "https://discord.com/oauth2/authorize"
  @token_url "https://discord.com/api/oauth2/token"
  @api_url "https://discord.com/api"
  @scope "identify"
  @timeout_ms 5_000

  @spec configured?(keyword()) :: boolean()
  def configured?(opts \\ []) do
    OAuth.present?(client_id(opts)) and OAuth.present?(client_secret(opts))
  end

  @spec authorize_url(String.t(), keyword()) :: {:ok, String.t()} | {:error, :not_configured}
  def authorize_url(state, opts \\ []) when is_binary(state) do
    if configured?(opts) do
      params = [
        client_id: client_id(opts),
        redirect_uri: redirect_uri(opts),
        response_type: "code",
        scope: @scope,
        state: state
      ]

      {:ok, OAuth.authorize_url(@authorize_url, params)}
    else
      {:error, :not_configured}
    end
  end

  @spec fetch_user_from_code(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def fetch_user_from_code(code, opts \\ []) when is_binary(code) do
    if configured?(opts) do
      headers = [
        {"accept", "application/json"},
        {"user-agent", OAuth.user_agent()}
      ]

      params = %{
        client_id: client_id(opts),
        client_secret: client_secret(opts),
        grant_type: "authorization_code",
        code: code,
        redirect_uri: redirect_uri(opts)
      }

      with {:ok, access_token} <- exchange_code(params, headers),
           {:ok, user} <- fetch_user(access_token) do
        {:ok, user}
      end
    else
      {:error, :not_configured}
    end
  end

  defp exchange_code(params, headers) do
    case HTTP.post_form(@token_url, headers, params, timeout: @timeout_ms) do
      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          access_token = map["access_token"]

          if OAuth.present?(access_token),
            do: {:ok, access_token},
            else: {:error, :invalid_token_response}
        end

      {:ok, %{status: status, body: body}} ->
        case OAuth.error_code(body) do
          nil -> {:error, {:http_error, status}}
          "invalid_grant" -> {:error, :invalid_grant}
          code -> {:error, {:oauth_error, status, code}}
        end

      {:error, reason} ->
        {:error, {:network, reason}}
    end
  end

  @spec fetch_user(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def fetch_user(access_token, _opts \\ []) when is_binary(access_token) do
    headers = [
      {"authorization", "Bearer " <> access_token},
      {"accept", "application/json"},
      {"user-agent", OAuth.user_agent()}
    ]

    case HTTP.get(@api_url <> "/users/@me", headers, timeout: @timeout_ms) do
      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          id =
            case map["id"] do
              value when is_binary(value) and value != "" -> value
              value when is_integer(value) -> Integer.to_string(value)
              _other -> nil
            end

          username = text_or_nil(map["username"])

          if is_nil(id) or is_nil(username) do
            {:error, :invalid_profile_response}
          else
            display_name = text_or_nil(map["global_name"]) || username
            avatar = text_or_nil(map["avatar"])

            {:ok,
             %{
               id: id,
               username: username,
               display_name: display_name,
               avatar_url: avatar_url(id, avatar)
             }}
          end
        end

      {:ok, %{status: 401}} ->
        {:error, :unauthorized}

      {:ok, %{status: status, body: body}} ->
        case OAuth.error_code(body) do
          nil -> {:error, {:http_error, status}}
          code -> {:error, {:oauth_error, status, code}}
        end

      {:error, reason} ->
        {:error, {:network, reason}}
    end
  end

  defp avatar_url(id, avatar) when is_binary(avatar) and avatar != "" do
    extension = if String.starts_with?(avatar, "a_"), do: "gif", else: "png"
    "https://cdn.discordapp.com/avatars/#{id}/#{avatar}.#{extension}?size=64"
  end

  defp avatar_url(id, _avatar) do
    index =
      case Integer.parse(id) do
        {integer, ""} -> rem(div(integer, 4_194_304), 6)
        _other -> 0
      end

    "https://cdn.discordapp.com/embed/avatars/#{index}.png"
  end

  defp redirect_uri(opts) do
    case Keyword.get(opts, :redirect_uri) do
      uri when is_binary(uri) and uri != "" -> uri
      _ -> OAuth.redirect_uri("/auth/discord/callback")
    end
  end

  defp client_id(opts) do
    Keyword.get(opts, :client_id, Application.get_env(:kingdombot, :discord_client_id))
  end

  defp client_secret(opts) do
    Keyword.get(opts, :client_secret, Application.get_env(:kingdombot, :discord_client_secret))
  end

  defp text_or_nil(value) when is_binary(value) and value != "", do: value
  defp text_or_nil(_value), do: nil
end
