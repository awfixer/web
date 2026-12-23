defmodule Kingdombot.Discord.TrackCommands do
  @moduledoc """
  Handlers for `/track`, `/album`, and `/artist`.

  Vencord's SpotifyShareCommands reads the user's local Discord desktop
  Spotify state. A bot cannot see that state, so these commands look up the
  caller's linked Spotify account through the Web API instead.
  """

  require Logger

  alias Kingdombot.Discord.Owner
  alias Kingdombot.Music

  @type result :: {:embed, map()} | {:ephemeral, String.t()}

  @doc "Fast, network-free response for `/link`."
  @spec link_instructions() :: result()
  def link_instructions do
    {:ephemeral,
     "`[link]` Connect Spotify at #{connections_url()}, then use `/track`, `/album`, or `/artist`."}
  end

  @spec handle(String.t(), map() | struct(), keyword()) :: result()
  def handle(command, interaction, opts \\ [])
      when command in ["track", "album", "artist"] do
    case Owner.interaction_user_id(interaction) do
      nil ->
        {:ephemeral, "`[error]` Couldn't identify your Discord user."}

      user_id ->
        respond(command, user_id, opts)
    end
  end

  defp respond(command, user_id, opts) do
    playback_opts = [
      accounts: Keyword.get(opts, :accounts, Kingdombot.Accounts),
      spotify: Keyword.get(opts, :spotify, Kingdombot.Accounts.Spotify)
    ]

    playback_opts =
      case Keyword.fetch(opts, :now) do
        {:ok, now} -> Keyword.put(playback_opts, :now, now)
        :error -> playback_opts
      end

    case Music.current_playback(user_id, playback_opts) do
      {:ok, playback} ->
        render(command, playback)

      :nothing_playing ->
        {:ephemeral, "`[nothing playing]` You're not listening to anything on Spotify right now."}

      :not_shareable ->
        {:ephemeral, "`[not shareable]` Your current Spotify item can't be shared."}

      {:error, :not_linked} ->
        {:ephemeral, "`[not linked]` Connect Spotify at #{connections_url()} and try again."}

      {:error, :reauth_required} ->
        {:ephemeral, "`[expired]` Reconnect Spotify at #{connections_url()} and try again."}

      {:error, {:quota_exceeded, retry_after}} ->
        {:ephemeral,
         "`[quota]` Spotify's API quota is exhausted, so this feature is temporarily unavailable." <>
           wait_suffix(retry_after)}

      {:error, {:rate_limited, retry_after}} ->
        {:ephemeral,
         "`[rate limit]` Spotify is rate limiting requests." <> wait_suffix(retry_after)}

      {:error, :forbidden} ->
        {:ephemeral,
         "`[forbidden]` Spotify refused the request (403). Make sure your Spotify account is on the app's allowlist, the app owner has Spotify Premium, the required scope is granted, or (for playback) your account has Premium."}

      {:error, :invalid_client} ->
        Logger.error("Spotify token refresh failed: invalid_client (check app credentials)")
        {:ephemeral, "`[config]` Spotify app credentials are misconfigured on the server."}

      {:error, {:http_error, status}} ->
        Logger.warning("Spotify API returned HTTP #{status}")

        {:ephemeral,
         "`[error]` Spotify returned an error (HTTP #{status}). Try again in a moment."}

      {:error, reason} ->
        Logger.warning("Spotify playback lookup failed: #{inspect(reason)}")
        {:ephemeral, "`[error]` Couldn't reach Spotify right now. Try again in a moment."}
    end
  end

  defp render("track", playback) do
    embed =
      %{
        title: truncate(playback.name, 256),
        description: truncate(track_description(playback), 4096),
        footer: spotify_attribution()
      }
      |> put_if(:url, valid_http_url(playback.url))
      |> put_if(:thumbnail, thumbnail(playback.image_url))

    {:embed, embed}
  end

  defp render("album", %{type: :track, album: %{name: name, url: url}} = playback)
       when is_binary(url) and url != "" do
    embed =
      %{
        title: truncate(name, 256),
        description: truncate(album_description(playback), 4096),
        footer: spotify_attribution()
      }
      |> put_if(:url, valid_http_url(url))
      |> put_if(:thumbnail, thumbnail(playback.image_url))

    {:embed, embed}
  end

  defp render("album", _playback) do
    {:ephemeral, "`[album]` That isn't a music track with a shareable album."}
  end

  defp render("artist", %{type: :track, artists: [artist | _rest]} = playback)
       when is_map(artist) do
    embed =
      %{
        title: truncate(Map.get(artist, :name, "Unknown artist"), 256),
        description: "`[artist]` on Spotify",
        footer: spotify_attribution()
      }
      |> put_if(:url, valid_http_url(Map.get(artist, :url)))
      |> put_if(:thumbnail, thumbnail(playback.image_url))

    {:embed, embed}
  end

  defp render("artist", _playback) do
    {:ephemeral, "`[artist]` There isn't a shareable artist for this Spotify item."}
  end

  defp track_description(%{type: :episode}) do
    "`[episode]` Podcast episode on Spotify"
  end

  defp track_description(%{type: :track} = playback) do
    artist_names =
      playback.artists
      |> Enum.map(&Map.get(&1, :name, "Unknown artist"))
      |> Enum.reject(&(&1 in [nil, ""]))

    artists_text =
      case artist_names do
        [] -> "Unknown artist"
        names -> Enum.join(names, ", ")
      end

    album_text =
      case playback.album do
        %{name: name} when is_binary(name) and name != "" -> "\n`[album]` #{name}"
        _other -> ""
      end

    "`[track]` by #{artists_text}#{album_text}"
  end

  defp album_description(%{artists: artists}) do
    artist_names =
      artists
      |> Enum.map(&Map.get(&1, :name, "Unknown artist"))
      |> Enum.reject(&(&1 in [nil, ""]))

    case artist_names do
      [] -> "`[album]` on Spotify"
      names -> "`[album]` by #{Enum.join(names, ", ")}"
    end
  end

  defp thumbnail(url) when is_binary(url) do
    case valid_http_url(url) do
      nil -> nil
      url -> %{url: url}
    end
  end

  defp thumbnail(_url), do: nil

  defp valid_http_url(url) when is_binary(url) do
    if String.starts_with?(url, ["https://", "http://"]), do: url, else: nil
  end

  defp valid_http_url(_url), do: nil

  defp put_if(map, _key, nil), do: map
  defp put_if(map, key, value), do: Map.put(map, key, value)

  defp truncate(value, max) when is_binary(value) do
    if String.length(value) > max do
      String.slice(value, 0, max - 1) <> "…"
    else
      value
    end
  end

  defp truncate(_value, _max), do: ""

  defp spotify_attribution do
    %{text: "Spotify", icon_url: bot_public_url() <> "/assets/spotify-icon.png"}
  end

  defp wait_suffix(seconds) when is_integer(seconds) and seconds > 0 do
    " Try again in #{format_wait(seconds)}."
  end

  defp wait_suffix(_seconds), do: " Try again later."

  defp format_wait(seconds) when seconds >= 60 do
    minutes = div(seconds, 60)
    rest = rem(seconds, 60)
    unit = if minutes == 1, do: "minute", else: "minutes"

    if rest == 0 do
      "#{minutes} #{unit}"
    else
      "#{minutes}m #{rest}s"
    end
  end

  defp format_wait(1), do: "1 second"
  defp format_wait(seconds), do: "#{seconds} seconds"

  defp dashboard_url do
    (Application.get_env(:kingdombot, :dashboard_url) ||
       "https://dash.acw.rest")
    |> String.trim_trailing("/")
  end

  defp connections_url, do: dashboard_url() <> "/connections"

  defp bot_public_url do
    (Application.get_env(:kingdombot, :status_url) ||
       "https://discordbot.acw.rest/")
    |> String.trim_trailing("/")
  end
end
