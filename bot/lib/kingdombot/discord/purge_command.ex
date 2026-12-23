defmodule Kingdombot.Discord.PurgeCommand do
  @moduledoc """
  Handles `/purge`: deletes the invoking user's own messages in the current
  conversation, scanning back at most 14 days.

  Discord's bulk-delete endpoint only works in guild channels and needs
  `MANAGE_MESSAGES`, so messages are deleted one by one. Page fetches run at
  100 messages per request and overlap with concurrent deletes; Nostrum's
  rate limiter handles Discord's per-route buckets. Messages that are already
  gone (404/10008) count as already cleaned up.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, Ids, Owner}

  @page_size 100
  @max_age_days 14
  @max_age_seconds @max_age_days * 24 * 60 * 60
  @default_concurrency 10
  @delete_timeout_ms 60_000

  @type summary :: %{
          deleted: non_neg_integer(),
          already_gone: non_neg_integer(),
          failed: non_neg_integer(),
          fetch_error: term() | nil,
          cutoff: DateTime.t()
        }

  @doc "Synchronous command handler returning an ephemeral response."
  @spec handle(map() | struct(), keyword()) :: {:ephemeral, String.t()}
  def handle(interaction, opts \\ []) do
    with {:ok, user_id} <- interaction_user_id(interaction),
         {:ok, channel_id} <- interaction_channel_id(interaction) do
      summary = purge(channel_id, user_id, opts)
      {:ephemeral, summary_message(summary)}
    else
      :error -> {:ephemeral, "`[purge]` Couldn't identify your user or this conversation."}
    end
  end

  @doc """
  Deletes messages authored by `user_id` in `channel_id` from the last 14 days.

  Options are intended for callers/tests: `:api` (Discord API module),
  `:fetch_page` (`fn channel_id, limit, before_id -> result end`),
  `:delete_message` (`fn channel_id, message_id -> result end`), `:now`,
  `:max_age_seconds`, and `:concurrency`.
  """
  @spec purge(integer(), integer(), keyword()) :: summary()
  def purge(channel_id, user_id, opts \\ [])
      when is_integer(channel_id) and is_integer(user_id) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

    fetch_page =
      Keyword.get(opts, :fetch_page, fn channel_id, limit, before_id ->
        api.get_channel_messages_page(channel_id, limit, before_id)
      end)

    delete_message =
      Keyword.get(opts, :delete_message, fn channel_id, message_id ->
        api.delete_message(channel_id, message_id)
      end)

    now = Keyword.get(opts, :now, DateTime.utc_now())
    max_age_seconds = Keyword.get(opts, :max_age_seconds, @max_age_seconds)
    cutoff = DateTime.add(now, -max_age_seconds, :second)
    concurrency = opts |> Keyword.get(:concurrency, @default_concurrency) |> max(1)

    initial = %{
      deleted: 0,
      already_gone: 0,
      failed: 0,
      fetch_error: nil,
      cutoff: cutoff
    }

    stream = message_stream(channel_id, user_id, cutoff, fetch_page, opts)

    summary =
      stream
      |> Task.async_stream(
        fn
          {:delete, message_id} -> {:delete, safe_delete(delete_message, channel_id, message_id)}
          {:fetch_error, reason} -> {:fetch_error, reason}
        end,
        max_concurrency: concurrency,
        ordered: false,
        timeout: @delete_timeout_ms,
        on_timeout: :kill_task
      )
      |> Enum.reduce(initial, fn
        {:ok, {:delete, result}}, acc ->
          classify_delete(result, acc, channel_id)

        {:ok, {:fetch_error, reason}}, acc ->
          %{acc | fetch_error: acc.fetch_error || reason}

        {:exit, reason}, acc ->
          Logger.warning("Purge delete task exited for channel #{channel_id}: #{inspect(reason)}")

          %{acc | failed: acc.failed + 1}
      end)

    log_outcome(summary, user_id, channel_id)
    summary
  end

  @doc "Formats a human-readable summary for the interaction response."
  @spec summary_message(summary()) :: String.t()
  def summary_message(%{deleted: 0, already_gone: 0, failed: 0, fetch_error: nil}) do
    "`[purge]` You have no messages from the last #{@max_age_days} days to delete here."
  end

  def summary_message(%{fetch_error: reason} = summary) when not is_nil(reason) do
    progress = progress_text(summary)

    if progress == "" do
      "`[purge]` Couldn't read this conversation's message history: #{format_error(reason)}."
    else
      "`[purge]` #{progress}, then couldn't read older message history: #{format_error(reason)}."
    end
  end

  def summary_message(summary) do
    "`[purge]` #{progress_text(summary)}."
  end

  defp progress_text(%{deleted: deleted, already_gone: already_gone, failed: failed}) do
    parts =
      [
        deleted > 0 && "Deleted #{pluralize(deleted, "message")} of yours",
        already_gone > 0 &&
          "#{already_gone} #{if already_gone == 1, do: "was", else: "were"} already gone",
        failed > 0 && "#{failed} couldn't be deleted"
      ]
      |> Enum.filter(& &1)

    case parts do
      [] -> ""
      parts -> Enum.join(parts, "; ") <> " (last #{@max_age_days} days)"
    end
  end

  defp pluralize(1, word), do: "1 #{word}"
  defp pluralize(count, word), do: "#{count} #{word}s"

  defp message_stream(channel_id, user_id, cutoff, fetch_page, opts) do
    Stream.resource(
      fn -> {:fetch, nil} end,
      fn
        {:done, _} ->
          {:halt, {:done, nil}}

        {:fetch, before_id} ->
          case safe_fetch(fetch_page, channel_id, @page_size, before_id) do
            {:ok, messages} when is_list(messages) and messages != [] ->
              candidates =
                messages
                |> Enum.filter(&(author_id(&1) == user_id and within_window?(&1, cutoff)))
                |> Enum.map(&message_id/1)
                |> Enum.filter(&is_integer/1)
                |> Enum.map(&{:delete, &1})

              next_state = next_page_state(messages, cutoff, opts)
              {candidates, next_state}

            {:ok, []} ->
              {:halt, {:done, nil}}

            {:error, reason} ->
              {[{:fetch_error, reason}], {:done, nil}}

            other ->
              {[{:fetch_error, {:unexpected_response, other}}], {:done, nil}}
          end
      end,
      fn _ -> :ok end
    )
  end

  defp safe_delete(delete_message, channel_id, message_id) do
    try do
      delete_message.(channel_id, message_id)
    rescue
      exception -> {:error, exception}
    catch
      kind, reason -> {:error, {kind, reason}}
    end
  end

  defp safe_fetch(fetch_page, channel_id, limit, before_id) do
    try do
      fetch_page.(channel_id, limit, before_id)
    rescue
      exception -> {:error, exception}
    catch
      kind, reason -> {:error, {kind, reason}}
    end
  end

  defp next_page_state(messages, cutoff, opts) do
    oldest = List.last(messages)
    page_size = Keyword.get(opts, :page_size, @page_size)

    cond do
      length(messages) < page_size ->
        {:done, nil}

      not within_window?(oldest, cutoff) ->
        {:done, nil}

      true ->
        case message_id(oldest) do
          id when is_integer(id) -> {:fetch, id}
          _ -> {:done, nil}
        end
    end
  end

  defp classify_delete(:ok, acc, _channel_id), do: %{acc | deleted: acc.deleted + 1}
  defp classify_delete({:ok}, acc, _channel_id), do: %{acc | deleted: acc.deleted + 1}
  defp classify_delete({:ok, _}, acc, _channel_id), do: %{acc | deleted: acc.deleted + 1}

  defp classify_delete({:error, reason}, acc, _channel_id) do
    if not_found_error?(reason) do
      %{acc | already_gone: acc.already_gone + 1}
    else
      %{acc | failed: acc.failed + 1}
    end
  end

  defp classify_delete(other, acc, _channel_id) do
    Logger.warning("Unexpected delete response during purge: #{inspect(other)}")
    %{acc | failed: acc.failed + 1}
  end

  defp not_found_error?(%Nostrum.Error.ApiError{status_code: 404}), do: true

  defp not_found_error?(%Nostrum.Error.ApiError{response: response}) do
    error_code(response) == 10008
  end

  defp not_found_error?({:error, :not_found}), do: true
  defp not_found_error?(:not_found), do: true
  defp not_found_error?(_reason), do: false

  defp error_code(%{code: 10_008}), do: 10_008
  defp error_code(%{"code" => 10_008}), do: 10_008
  defp error_code(_response), do: nil

  defp within_window?(message, cutoff) do
    case message_timestamp(message) do
      %DateTime{} = timestamp -> DateTime.compare(timestamp, cutoff) != :lt
      _ -> false
    end
  end

  defp message_timestamp(message) do
    case field(message, :timestamp) do
      %DateTime{} = timestamp ->
        timestamp

      %NaiveDateTime{} = timestamp ->
        DateTime.from_naive!(timestamp, "Etc/UTC")

      value when is_binary(value) ->
        case DateTime.from_iso8601(value) do
          {:ok, timestamp, _offset} -> timestamp
          _ -> snowflake_timestamp(message)
        end

      _ ->
        snowflake_timestamp(message)
    end
  end

  defp snowflake_timestamp(message) do
    case message_id(message) do
      id when is_integer(id) and id > 0 ->
        id
        |> Bitwise.bsr(22)
        |> Kernel.+(1_420_070_400_000)
        |> DateTime.from_unix!(:millisecond)

      _ ->
        nil
    end
  end

  defp author_id(%{author: %{id: id}}), do: parse_id(id)
  defp author_id(%{author: %{"id" => id}}), do: parse_id(id)
  defp author_id(%{"author" => %{"id" => id}}), do: parse_id(id)
  defp author_id(%{"author" => %{id: id}}), do: parse_id(id)
  defp author_id(_message), do: nil

  defp message_id(message), do: message |> field(:id) |> parse_id()

  defp parse_id(value) do
    case Ids.parse(value) do
      {:ok, id} -> id
      :error -> nil
    end
  end

  defp field(%Nostrum.Struct.Message{} = message, key), do: Map.get(message, key)

  defp field(map, key) when is_map(map) do
    case Map.fetch(map, key) do
      {:ok, value} -> value
      :error -> Map.get(map, Atom.to_string(key))
    end
  end

  defp field(_value, _key), do: nil

  defp interaction_user_id(interaction) do
    case Owner.interaction_user_id(interaction) do
      nil -> :error
      id -> {:ok, id}
    end
  end

  defp interaction_channel_id(interaction) do
    value =
      case interaction do
        %{"channel_id" => channel_id} -> channel_id
        %Nostrum.Struct.Interaction{channel_id: channel_id} -> channel_id
        _ -> nil
      end

    case Ids.parse(value) do
      {:ok, id} -> {:ok, id}
      :error -> :error
    end
  end

  defp format_error(%Nostrum.Error.ApiError{status_code: status}) when is_integer(status) do
    "Discord returned HTTP #{status}"
  end

  defp format_error(reason) when is_binary(reason), do: reason
  defp format_error(reason), do: reason |> inspect() |> String.slice(0, 200)

  defp log_outcome(summary, user_id, channel_id) do
    Kingdombot.Sentry.count("discord.purge_command", %{
      outcome: if(summary.fetch_error, do: "fetch_error", else: "completed")
    })

    Logger.info(
      "Purged messages in channel #{channel_id} for user #{user_id}: " <>
        "deleted=#{summary.deleted} already_gone=#{summary.already_gone} failed=#{summary.failed} fetch_error=#{inspect(summary.fetch_error)}"
    )
  end
end
