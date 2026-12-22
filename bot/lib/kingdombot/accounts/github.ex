defmodule Kingdombot.Accounts.GitHub do
  @moduledoc """
  GitHub OAuth app (authorization code) client for linking a GitHub profile.
  """

  @behaviour Kingdombot.Accounts.Provider

  alias Kingdombot.Accounts.OAuth
  alias Kingdombot.HTTP

  @authorize_url "https://github.com/login/oauth/authorize"
  @token_url "https://github.com/login/oauth/access_token"
  @api_url "https://api.github.com"
  @scope "read:user"
  @timeout_ms 5_000

  @impl true
  def configured?, do: configured?([])

  @spec configured?(keyword()) :: boolean()
  def configured?(opts) do
    OAuth.present?(client_id(opts)) and OAuth.present?(client_secret(opts))
  end

  @impl true
  def authorize_url(state), do: authorize_url(state, [])

  @spec authorize_url(String.t(), keyword()) :: {:ok, String.t()} | {:error, :not_configured}
  def authorize_url(state, opts) when is_binary(state) do
    if configured?(opts) do
      params = [
        client_id: client_id(opts),
        redirect_uri: redirect_uri(opts),
        scope: @scope,
        state: state
      ]

      {:ok, OAuth.authorize_url(@authorize_url, params)}
    else
      {:error, :not_configured}
    end
  end

  @impl true
  def connect(code), do: connect(code, [])

  @spec connect(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def connect(code, opts) when is_binary(code) do
    with {:ok, tokens} <- exchange_code(code, opts),
         {:ok, profile} <- fetch_profile(tokens.access_token, opts) do
      link = %{
        account_id: profile.account_id,
        login: profile.login,
        name: profile.name,
        avatar_url: profile.avatar_url,
        profile_url: profile.profile_url,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: expires_at(tokens.expires_in),
        scopes: tokens.scope,
        linked_at: DateTime.utc_now() |> DateTime.to_iso8601()
      }

      {:ok, link}
    end
  end

  @spec exchange_code(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def exchange_code(code, opts \\ []) when is_binary(code) do
    if configured?(opts) do
      headers = [
        {"accept", "application/json"},
        {"user-agent", OAuth.user_agent()}
      ]

      params = %{
        client_id: client_id(opts),
        client_secret: client_secret(opts),
        code: code,
        redirect_uri: redirect_uri(opts)
      }

      case HTTP.post_form(@token_url, headers, params, timeout: @timeout_ms) do
        {:ok, %{status: status, body: body}} when status in 200..299 ->
          with {:ok, map} <- OAuth.decode_json(body) do
            access_token = map["access_token"]

            cond do
              OAuth.present?(access_token) ->
                expires_in = map["expires_in"]
                expires_in = if is_integer(expires_in) and expires_in > 0, do: expires_in

                {:ok,
                 %{
                   access_token: access_token,
                   refresh_token:
                     if(OAuth.present?(map["refresh_token"]), do: map["refresh_token"]),
                   expires_in: expires_in,
                   scope: map["scope"]
                 }}

              is_binary(map["error"]) ->
                {:error, {:oauth_error, status, map["error"]}}

              true ->
                {:error, :invalid_token_response}
            end
          end

        {:ok, %{status: status, body: body}} ->
          case OAuth.error_code(body) do
            nil -> {:error, {:http_error, status}}
            code -> {:error, {:oauth_error, status, code}}
          end

        {:error, reason} ->
          {:error, {:network, reason}}
      end
    else
      {:error, :not_configured}
    end
  end

  @spec fetch_profile(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def fetch_profile(access_token, _opts \\ []) when is_binary(access_token) do
    headers = [
      {"authorization", "Bearer " <> access_token},
      {"accept", "application/vnd.github+json"},
      {"user-agent", OAuth.user_agent()},
      {"x-github-api-version", "2022-11-28"}
    ]

    case HTTP.get(@api_url <> "/user", headers, timeout: @timeout_ms) do
      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          login = text_or_nil(map["login"])

          if is_nil(login) do
            {:error, :invalid_profile_response}
          else
            account_id =
              case map["id"] do
                id when is_integer(id) -> Integer.to_string(id)
                id when is_binary(id) -> id
                _other -> nil
              end

            {:ok,
             %{
               account_id: account_id,
               login: login,
               name: text_or_nil(map["name"]) || login,
               avatar_url: text_or_nil(map["avatar_url"]),
               profile_url: text_or_nil(map["html_url"]) || "https://github.com/#{login}"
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

  defp redirect_uri(opts) do
    case Keyword.get(opts, :redirect_uri) do
      uri when is_binary(uri) and uri != "" -> uri
      _ -> OAuth.redirect_uri("/auth/github/callback")
    end
  end

  defp client_id(opts) do
    Keyword.get(opts, :client_id, Application.get_env(:kingdombot, :github_client_id))
  end

  defp client_secret(opts) do
    Keyword.get(opts, :client_secret, Application.get_env(:kingdombot, :github_client_secret))
  end

  defp expires_at(expires_in) when is_integer(expires_in) and expires_in > 0 do
    System.system_time(:second) + expires_in
  end

  defp expires_at(_expires_in), do: nil

  defp text_or_nil(value) when is_binary(value) and value != "", do: value
  defp text_or_nil(_value), do: nil
end
