defmodule Kingdombot.Music do
  @moduledoc """
  Resolves a Discord user's linked Spotify account to their current playback.

  Handles access-token expiry, refresh-token rotation, one retry when Spotify
  rejects a token that has not yet reached its stored expiry time, and a short
  in-memory playback cache to stay within Spotify's Personal-tier quota.
  """

  alias Kingdombot.Accounts
  alias Kingdombot.Accounts.{PlaybackCache, Spotify}

  @expiry_margin_seconds 60
  @default_cache_seconds 5

  @type playback_result ::
          {:ok, map()}
          | :nothing_playing
          | :not_shareable
          | {:error, :not_linked | :reauth_required | term()}

  @spec current_playback(integer() | String.t(), keyword()) :: playback_result()
  def current_playback(user_id, opts \\ []) do
    accounts = Keyword.get(opts, :accounts, Accounts)
    spotify = Keyword.get(opts, :spotify, Spotify)
    now = Keyword.get(opts, :now, System.system_time(:second))
    cache = Keyword.get(opts, :cache, PlaybackCache)

    cache_ttl =
      Keyword.get(
        opts,
        :cache_ttl,
        Application.get_env(:kingdombot, :spotify_playback_cache_seconds, @default_cache_seconds)
      )

    with {:ok, link} <- fetch_link(accounts, user_id) do
      cache_key = {:spotify_playback, to_string(user_id), Map.get(link, :account_id)}

      case cached_result(cache, cache_ttl, cache_key) do
        {:ok, result} ->
          result

        :miss ->
          result = fetch_and_refresh(user_id, link, accounts, spotify, now)
          maybe_cache(cache, cache_ttl, cache_key, result)
          result
      end
    end
  end

  defp fetch_and_refresh(user_id, link, accounts, spotify, now) do
    with {:ok, link} <- ensure_fresh_token(user_id, link, accounts, spotify, now) do
      case spotify.currently_playing(link.access_token) do
        {:ok, playback} ->
          {:ok, playback}

        :nothing_playing ->
          :nothing_playing

        :not_shareable ->
          :not_shareable

        {:error, :unauthorized} ->
          retry_after_refresh(user_id, link, accounts, spotify, now)

        {:error, reason} ->
          {:error, reason}
      end
    end
  end

  defp cached_result(_cache, ttl, _key) when ttl <= 0, do: :miss
  defp cached_result(false, _ttl, _key), do: :miss
  defp cached_result(nil, _ttl, _key), do: :miss
  defp cached_result(cache, _ttl, key), do: PlaybackCache.get(key, cache)

  defp maybe_cache(_cache, ttl, _key, _result) when ttl <= 0, do: :ok
  defp maybe_cache(false, _ttl, _key, _result), do: :ok
  defp maybe_cache(nil, _ttl, _key, _result), do: :ok

  defp maybe_cache(cache, ttl, key, result)
       when result in [:nothing_playing, :not_shareable] or
              (is_tuple(result) and elem(result, 0) == :ok) do
    PlaybackCache.put(key, result, ttl * 1000, cache)
  end

  defp maybe_cache(_cache, _ttl, _key, _result), do: :ok

  defp fetch_link(accounts, user_id, opts \\ []) do
    case Accounts.get_link(user_id, :spotify, accounts, opts) do
      {:ok, link} -> {:ok, link}
      :error -> {:error, :not_linked}
    end
  end

  defp ensure_fresh_token(user_id, link, accounts, spotify, now) do
    if fresh?(link, now) do
      {:ok, link}
    else
      refresh(user_id, link, accounts, spotify, now)
    end
  end

  defp fresh?(%{access_token: token, expires_at: expires_at}, now)
       when is_binary(token) and token != "" do
    is_nil(expires_at) or (is_integer(expires_at) and expires_at - now > @expiry_margin_seconds)
  end

  defp fresh?(_link, _now), do: false

  defp refresh(user_id, link, accounts, spotify, now) do
    case Map.get(link, :refresh_token) do
      refresh_token when is_binary(refresh_token) and refresh_token != "" ->
        case spotify.refresh_access_token(refresh_token) do
          {:ok, tokens} ->
            store_refreshed(user_id, link, tokens, accounts, now)

          {:error, :invalid_grant} ->
            # Another Machine may have rotated the refresh token while our
            # shared cache still held the previous one. Re-read the link from
            # the database before declaring the authorization expired.
            recover_rotated_refresh_token(user_id, link, accounts, spotify, now)

          {:error, :not_configured} ->
            {:error, :spotify_not_configured}

          {:error, reason} ->
            {:error, reason}
        end

      _other ->
        {:error, :reauth_required}
    end
  end

  defp recover_rotated_refresh_token(user_id, link, accounts, spotify, now) do
    case fetch_link(accounts, user_id, fresh: true) do
      {:ok, fresh_link} ->
        fresh_refresh = Map.get(fresh_link, :refresh_token)
        used_refresh = Map.get(link, :refresh_token)

        if present?(fresh_refresh) and fresh_refresh != used_refresh do
          refresh(user_id, fresh_link, accounts, spotify, now)
        else
          # The refresh token is expired, revoked, or already replaced.
          # Delete stored tokens and require the user to authorize again.
          Accounts.delete_link(user_id, :spotify, accounts)
          {:error, :reauth_required}
        end

      {:error, :not_linked} ->
        {:error, :reauth_required}

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp store_refreshed(user_id, link, tokens, accounts, now) do
    updates = %{
      access_token: tokens.access_token,
      expires_at: now + tokens.expires_in
    }

    updates =
      if present?(tokens[:refresh_token]) do
        Map.put(updates, :refresh_token, tokens.refresh_token)
      else
        updates
      end

    updates =
      if is_binary(tokens[:scope]) and tokens.scope != "" do
        Map.put(updates, :scopes, tokens.scope)
      else
        updates
      end

    case Accounts.update_link(user_id, :spotify, updates, accounts) do
      :ok -> {:ok, Map.merge(link, updates)}
      {:error, :not_found} -> {:error, :not_linked}
    end
  end

  defp retry_after_refresh(user_id, link, accounts, spotify, now) do
    with {:ok, updated_link} <- refresh(user_id, link, accounts, spotify, now) do
      case spotify.currently_playing(updated_link.access_token) do
        {:ok, playback} -> {:ok, playback}
        :nothing_playing -> :nothing_playing
        :not_shareable -> :not_shareable
        {:error, :unauthorized} -> {:error, :reauth_required}
        {:error, reason} -> {:error, reason}
      end
    end
  end

  defp present?(value), do: is_binary(value) and value != ""
end
