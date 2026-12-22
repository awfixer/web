defmodule Kingdombot.Accounts.Spotify do
  @moduledoc """
  Spotify Web API client for Personal-tier apps.

  Uses Authorization Code OAuth with the
  `user-read-currently-playing` scope and only the `/me` and
  `/me/player/currently-playing` endpoints from the Personal OpenAPI spec.
  Handles token refresh, 401 retry-once semantics, 403 permission errors,
  and 429 rate-limit/quota responses.
  """

  @behaviour Kingdombot.Accounts.Provider

  alias Kingdombot.Accounts.OAuth
  alias Kingdombot.HTTP

  @authorize_url "https://accounts.spotify.com/authorize"
  @token_url "https://accounts.spotify.com/api/token"
  @api_url "https://api.spotify.com/v1"
  @default_scope "user-read-currently-playing"
  @api_timeout_ms 1_200
  @token_timeout_ms 1_000
  @default_max_rate_limit_retries 2
  @default_retry_budget_ms 1_500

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
        response_type: "code",
        redirect_uri: redirect_uri(opts),
        scope: @default_scope,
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
      {:ok,
       %{
         account_id: profile.id,
         display_name: profile.display_name,
         access_token: tokens.access_token,
         refresh_token: tokens.refresh_token,
         expires_at: System.system_time(:second) + tokens.expires_in,
         scopes: tokens.scope,
         linked_at: DateTime.utc_now() |> DateTime.to_iso8601()
       }}
    end
  end

  @spec exchange_code(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def exchange_code(code, opts \\ []) when is_binary(code) do
    if configured?(opts) do
      token_request(
        %{
          grant_type: "authorization_code",
          code: code,
          redirect_uri: redirect_uri(opts)
        },
        opts,
        true
      )
    else
      {:error, :not_configured}
    end
  end

  @spec refresh_access_token(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def refresh_access_token(refresh_token, opts \\ []) when is_binary(refresh_token) do
    if configured?(opts) do
      token_request(
        %{
          grant_type: "refresh_token",
          refresh_token: refresh_token
        },
        opts,
        false
      )
    else
      {:error, :not_configured}
    end
  end

  @spec fetch_profile(String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def fetch_profile(access_token, opts \\ []) when is_binary(access_token) do
    case api_get("/me", access_token, opts) do
      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          id = text_or_nil(map["account_id"]) || text_or_nil(map["id"])
          display_name = text_or_nil(map["display_name"]) || id || "Spotify account"
          {:ok, %{id: id, display_name: display_name}}
        end

      {:error, reason} ->
        {:error, reason}
    end
  end

  @doc """
  Fetches the user's currently playing item and normalizes it into a small
  playback map. Returns `:nothing_playing` for HTTP 204, `:not_shareable` for
  ads/local files/unsupported items, or `{:error, reason}`.
  """
  @spec currently_playing(String.t(), keyword()) ::
          {:ok, map()} | :nothing_playing | :not_shareable | {:error, term()}
  def currently_playing(access_token, opts \\ []) when is_binary(access_token) do
    path = "/me/player/currently-playing?additional_types=track,episode"

    case api_get(path, access_token, opts) do
      {:ok, %{status: 204}} ->
        :nothing_playing

      {:ok, %{status: 200, body: body}} when body in [nil, ""] ->
        :nothing_playing

      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          normalize_playback(map)
        end

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp api_get(path, access_token, opts) do
    url = @api_url <> path
    max_retries = Keyword.get(opts, :max_rate_limit_retries, @default_max_rate_limit_retries)
    sleep = Keyword.get(opts, :sleep, &Process.sleep/1)
    budget_ms = Keyword.get(opts, :retry_budget_ms, @default_retry_budget_ms)
    deadline = System.monotonic_time(:millisecond) + budget_ms

    do_api_get(url, access_token, 0, max_retries, deadline, sleep)
  end

  defp do_api_get(url, access_token, attempt, max_retries, deadline, sleep) do
    case HTTP.get(url, api_headers(access_token), timeout: @api_timeout_ms) do
      {:ok, %{status: 429} = response} ->
        handle_rate_limit(response, url, access_token, attempt, max_retries, deadline, sleep)

      {:ok, %{status: 200} = response} ->
        {:ok, response}

      {:ok, %{status: 204} = response} ->
        {:ok, response}

      {:ok, %{status: 401}} ->
        {:error, :unauthorized}

      {:ok, %{status: 403}} ->
        {:error, :forbidden}

      {:ok, %{status: status, body: body}} ->
        http_error(status, body)

      {:error, reason} ->
        {:error, {:network, reason}}
    end
  end

  defp handle_rate_limit(response, url, access_token, attempt, max_retries, deadline, sleep) do
    body = Map.get(response, :body, "")

    if rate_limit_reason(body) == "QUOTA_EXCEEDED" do
      {:error, {:quota_exceeded, OAuth.retry_after_seconds(response)}}
    else
      wait_seconds = OAuth.retry_after_seconds(response) || 1
      wait_ms = wait_seconds * 1000
      remaining_ms = deadline - System.monotonic_time(:millisecond)

      if attempt < max_retries and wait_ms <= remaining_ms do
        sleep.(wait_ms)
        do_api_get(url, access_token, attempt + 1, max_retries, deadline, sleep)
      else
        {:error, {:rate_limited, wait_seconds}}
      end
    end
  end

  defp rate_limit_reason(body) do
    case OAuth.decode_json(body) do
      {:ok, %{"error" => %{"reason" => reason}}} when is_binary(reason) -> reason
      {:ok, %{"reason" => reason}} when is_binary(reason) -> reason
      _other -> nil
    end
  end

  defp token_request(params, opts, require_refresh) do
    credentials =
      Base.encode64(client_id(opts) <> ":" <> client_secret(opts))

    headers = [
      {"authorization", "Basic " <> credentials},
      {"accept", "application/json"},
      {"user-agent", OAuth.user_agent()}
    ]

    case HTTP.post_form(@token_url, headers, params, timeout: @token_timeout_ms) do
      {:ok, %{status: 200, body: body}} ->
        with {:ok, map} <- OAuth.decode_json(body) do
          parse_tokens(map, require_refresh)
        end

      {:ok, %{status: 429} = response} ->
        {:error, {:rate_limited, OAuth.retry_after_seconds(response) || 1}}

      {:ok, %{status: status, body: body}} ->
        case OAuth.error_code(body) do
          nil -> {:error, {:http_error, status}}
          "invalid_grant" -> {:error, :invalid_grant}
          "invalid_client" -> {:error, :invalid_client}
          code -> {:error, {:oauth_error, status, code}}
        end

      {:error, reason} ->
        {:error, {:network, reason}}
    end
  end

  defp parse_tokens(map, require_refresh) do
    access_token = map["access_token"]
    refresh_token = map["refresh_token"]
    expires_in = map["expires_in"]

    cond do
      not OAuth.present?(access_token) ->
        {:error, :invalid_token_response}

      require_refresh and not OAuth.present?(refresh_token) ->
        {:error, :missing_refresh_token}

      is_integer(expires_in) and expires_in > 0 ->
        {:ok,
         %{
           access_token: access_token,
           refresh_token: if(OAuth.present?(refresh_token), do: refresh_token),
           expires_in: expires_in,
           scope: map["scope"]
         }}

      is_nil(expires_in) ->
        {:ok,
         %{
           access_token: access_token,
           refresh_token: if(OAuth.present?(refresh_token), do: refresh_token),
           expires_in: 3600,
           scope: map["scope"]
         }}

      true ->
        {:error, :invalid_token_response}
    end
  end

  defp api_headers(access_token) do
    [
      {"authorization", "Bearer " <> access_token},
      {"accept", "application/json"},
      {"user-agent", OAuth.user_agent()}
    ]
  end

  defp redirect_uri(opts) do
    case Keyword.get(opts, :redirect_uri) do
      uri when is_binary(uri) and uri != "" -> uri
      _ -> OAuth.redirect_uri("/auth/spotify/callback")
    end
  end

  defp client_id(opts) do
    Keyword.get(opts, :client_id, Application.get_env(:kingdombot, :spotify_client_id))
  end

  defp client_secret(opts) do
    Keyword.get(opts, :client_secret, Application.get_env(:kingdombot, :spotify_client_secret))
  end

  defp http_error(status, body) do
    case OAuth.error_code(body) do
      nil -> {:error, {:http_error, status}}
      code -> {:error, {:oauth_error, status, code}}
    end
  end

  defp normalize_playback(%{"item" => item, "currently_playing_type" => "track"} = playback)
       when is_map(item) do
    normalize_track(item, playback)
  end

  defp normalize_playback(%{"item" => item, "currently_playing_type" => "episode"} = playback)
       when is_map(item) do
    normalize_episode(item, playback)
  end

  defp normalize_playback(%{"item" => item} = playback) when is_map(item) do
    cond do
      is_map(item["album"]) or is_list(item["artists"]) -> normalize_track(item, playback)
      is_map(item["show"]) -> normalize_episode(item, playback)
      true -> :not_shareable
    end
  end

  defp normalize_playback(_map), do: :not_shareable

  defp normalize_track(item, playback) do
    url = external_url(item) || spotify_url("track", item["id"])

    if item["is_local"] == true or is_nil(url) do
      :not_shareable
    else
      album = normalize_album(item["album"])
      artists = normalize_artists(item["artists"])
      image_url = (album && album.image_url) || largest_image(item["images"])

      {:ok,
       %{
         type: :track,
         name: text_or(item["name"], "Unknown track"),
         url: url,
         image_url: image_url,
         album: album,
         artists: artists,
         progress_ms: integer_or_nil(playback["progress_ms"]),
         duration_ms: integer_or_nil(item["duration_ms"]),
         is_playing: playback["is_playing"] == true
       }}
    end
  end

  defp normalize_episode(item, playback) do
    url = external_url(item) || spotify_url("episode", item["id"])

    if is_nil(url) do
      :not_shareable
    else
      show = if is_map(item["show"]), do: item["show"], else: %{}
      image_url = largest_image(item["images"]) || largest_image(show["images"])

      {:ok,
       %{
         type: :episode,
         name: text_or(item["name"], "Podcast episode"),
         url: url,
         image_url: image_url,
         album: nil,
         artists: [],
         progress_ms: integer_or_nil(playback["progress_ms"]),
         duration_ms: integer_or_nil(item["duration_ms"]),
         is_playing: playback["is_playing"] == true
       }}
    end
  end

  defp normalize_album(album) when is_map(album) do
    %{
      name: text_or(album["name"], "Unknown album"),
      url: external_url(album) || spotify_url("album", album["id"]),
      image_url: largest_image(album["images"])
    }
  end

  defp normalize_album(_album), do: nil

  defp normalize_artists(artists) when is_list(artists) do
    artists
    |> Enum.filter(&is_map/1)
    |> Enum.map(fn artist ->
      %{
        name: text_or(artist["name"], "Unknown artist"),
        url: external_url(artist) || spotify_url("artist", artist["id"])
      }
    end)
  end

  defp normalize_artists(_artists), do: []

  defp external_url(%{"external_urls" => %{"spotify" => url}})
       when is_binary(url) and url != "",
       do: url

  defp external_url(_map), do: nil

  defp spotify_url(_kind, nil), do: nil

  defp spotify_url(kind, id) when is_binary(id) and id != "" do
    "https://open.spotify.com/#{kind}/#{id}"
  end

  defp spotify_url(_kind, _id), do: nil

  defp largest_image(images) when is_list(images) do
    Enum.find_value(images, fn
      %{"url" => url} when is_binary(url) and url != "" -> url
      _other -> nil
    end)
  end

  defp largest_image(_images), do: nil

  defp text_or(value, _default) when is_binary(value) and value != "", do: value
  defp text_or(_value, default), do: default

  defp text_or_nil(value) when is_binary(value) and value != "", do: value
  defp text_or_nil(_value), do: nil

  defp integer_or_nil(value) when is_integer(value), do: value
  defp integer_or_nil(_value), do: nil
end
