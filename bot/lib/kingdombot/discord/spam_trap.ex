defmodule Kingdombot.Discord.SpamTrap do
  @moduledoc """
  Spam trap channel behaviour.

  The bot runs in a single guild, so the trap channel is fixed. On gateway
  READY (and startup catch-up) the bot ensures a Components V2 notice is
  present in the channel. Any human or webhook message posted in the channel
  after that is treated as spam and the author is banned with no appeal path.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, ModerationLog}

  @channel_id 1_585_197_925_989_097_623
  # Shared moderator-only audit log channel; see Kingdombot.Discord.ModerationLog.
  @log_channel_id ModerationLog.channel_id()
  @components_v2_flag 32_768
  @container_type 17
  @text_display_type 10
  @notice_history_limit 100
  @ban_reason "Message sent in spam trap channel"

  @notice_text """
  **Spam trap**

  This channel is a trap for spammers. Anyone who sends a message in this channel will be banned, and there is no way to appeal that ban.
  """

  @notice_payload %{
    flags: @components_v2_flag,
    allowed_mentions: :none,
    components: [
      %{
        type: @container_type,
        components: [
          %{
            type: @text_display_type,
            content: @notice_text
          }
        ]
      }
    ]
  }

  @doc "The fixed spam trap channel ID."
  @spec channel_id() :: integer()
  def channel_id, do: @channel_id

  @doc "The fixed moderator-only ban log channel ID."
  @spec log_channel_id() :: integer()
  def log_channel_id, do: @log_channel_id

  @doc "Whether a channel is the spam trap channel."
  @spec trap_channel?(integer() | nil) :: boolean()
  def trap_channel?(@channel_id), do: true
  def trap_channel?(_channel_id), do: false

  @doc "The Components V2 message payload posted in the trap channel."
  @spec notice_payload() :: map()
  def notice_payload, do: @notice_payload

  @doc "Builds the Components V2 ban log payload posted to the moderator channel."
  @spec ban_log_payload(integer(), integer() | nil, DateTime.t()) :: map()
  def ban_log_payload(user_id, message_id \\ nil, banned_at \\ DateTime.utc_now())
      when is_integer(user_id) do
    message_line =
      if is_integer(message_id) do
        "\n**Message:** `#{message_id}`"
      else
        ""
      end

    text = """
    **Spam trap ban**

    **User:** <@#{user_id}> (`#{user_id}`)
    **Channel:** <##{@channel_id}>#{message_line}
    **Time:** <t:#{DateTime.to_unix(banned_at, :second)}:f>

    Banned for sending a message in the spam trap channel. No appeal.
    """

    components_v2_payload(text)
  end

  @doc """
  Processes a gateway `MESSAGE_CREATE` message. Bans the author when the
  message was sent in the trap channel, ignoring bots, webhooks, and messages
  in other channels.
  """
  @spec handle_message(Nostrum.Struct.Message.t(), keyword()) ::
          {:banned, integer()} | {:error, term()} | :ignore
  def handle_message(message, opts \\ [])

  def handle_message(%Nostrum.Struct.Message{} = message, opts) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

    cond do
      not trap_channel?(message.channel_id) ->
        :ignore

      ignored_author?(message) ->
        :ignore

      true ->
        ban_author(api, message, opts)
    end
  end

  def handle_message(_message, _opts), do: :ignore

  @doc """
  Ensures the trap notice exists in the channel. Checks recent channel history
  first so reconnects, restarts, and leader failover do not duplicate it.
  """
  @spec ensure_notice(keyword()) ::
          {:ok, :sent | :exists} | {:error, term()}
  def ensure_notice(opts \\ []) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))
    bot_user_id = Keyword.get(opts, :bot_user_id)

    if is_integer(bot_user_id) do
      do_ensure_notice(api, bot_user_id)
    else
      Logger.warning("Skipping spam trap notice: bot user ID is unavailable")
      {:error, :missing_bot_user_id}
    end
  end

  defp do_ensure_notice(api, bot_user_id) do
    case api.get_channel_messages(@channel_id, @notice_history_limit) do
      {:ok, messages} when is_list(messages) ->
        if Enum.any?(messages, &notice_message?(&1, bot_user_id)) do
          Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "exists"})
          {:ok, :exists}
        else
          send_notice(api)
        end

      {:error, reason} ->
        Logger.warning("Could not check spam trap channel history: #{inspect(reason)}")
        Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "history_error"})
        {:error, reason}

      other ->
        Logger.warning("Could not check spam trap channel history: #{inspect(other)}")
        Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "history_error"})
        {:error, other}
    end
  end

  defp send_notice(api) do
    case api.create_message(@channel_id, @notice_payload) do
      {:ok, _message} ->
        Logger.info("Posted spam trap notice in channel #{@channel_id}")
        Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "sent"})
        {:ok, :sent}

      {:error, reason} ->
        Logger.error("Failed to post spam trap notice: #{inspect(reason)}")
        Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "send_failed"})
        {:error, reason}

      other ->
        Logger.error("Failed to post spam trap notice: #{inspect(other)}")
        Kingdombot.Sentry.count("discord.spam_trap.notice", %{outcome: "send_failed"})
        {:error, other}
    end
  end

  defp notice_message?(
         %Nostrum.Struct.Message{author: author, components: components},
         bot_user_id
       ) do
    author_id = author_id(author)

    author_id == bot_user_id and is_list(components) and
      Enum.any?(components, &(&1.type == @container_type))
  end

  defp notice_message?(_message, _bot_user_id), do: false

  defp author_id(%{id: id}) when is_integer(id), do: id
  defp author_id(_author), do: nil

  defp ignored_author?(%{author: nil}), do: true
  defp ignored_author?(%{author: %{bot: true}}), do: true
  defp ignored_author?(%{webhook_id: webhook_id}) when not is_nil(webhook_id), do: true
  defp ignored_author?(_message), do: false

  defp ban_author(api, %{guild_id: guild_id, author: author} = message, opts)
       when is_integer(guild_id) and is_map(author) do
    user_id = Map.get(author, :id)
    message_id = Map.get(message, :id)

    if is_integer(user_id) do
      case api.ban_member(guild_id, user_id, @ban_reason) do
        :ok ->
          record_ban(api, guild_id, user_id, message_id, opts)

        {:ok} ->
          record_ban(api, guild_id, user_id, message_id, opts)

        {:error, reason} ->
          Logger.error(
            "Failed to ban user #{user_id} from guild #{guild_id} for posting in spam trap channel: #{inspect(reason)}"
          )

          Kingdombot.Sentry.count("discord.spam_trap.bans", %{outcome: "failed"})
          {:error, reason}

        other ->
          Logger.error(
            "Failed to ban user #{user_id} from guild #{guild_id} for posting in spam trap channel: #{inspect(other)}"
          )

          Kingdombot.Sentry.count("discord.spam_trap.bans", %{outcome: "failed"})
          {:error, other}
      end
    else
      :ignore
    end
  end

  defp ban_author(_api, _message, _opts), do: :ignore

  defp record_ban(api, guild_id, user_id, message_id, opts) do
    Logger.info(
      "Banned user #{user_id} from guild #{guild_id} for posting in spam trap channel #{@channel_id}"
    )

    Kingdombot.Sentry.count("discord.spam_trap.bans", %{outcome: "banned"})
    log_ban(api, user_id, message_id, opts)
    {:banned, user_id}
  end

  defp log_ban(api, user_id, message_id, opts) do
    banned_at = Keyword.get(opts, :now, DateTime.utc_now())
    payload = ban_log_payload(user_id, message_id, banned_at)

    case api.create_message(@log_channel_id, payload) do
      {:ok, _message} ->
        Kingdombot.Sentry.count("discord.spam_trap.ban_log", %{outcome: "sent"})
        :ok

      {:error, reason} ->
        Logger.error(
          "Failed to post spam trap ban log for user #{user_id} in channel #{@log_channel_id}: #{inspect(reason)}"
        )

        Kingdombot.Sentry.count("discord.spam_trap.ban_log", %{outcome: "failed"})
        {:error, reason}

      other ->
        Logger.error(
          "Failed to post spam trap ban log for user #{user_id} in channel #{@log_channel_id}: #{inspect(other)}"
        )

        Kingdombot.Sentry.count("discord.spam_trap.ban_log", %{outcome: "failed"})
        {:error, other}
    end
  end

  defp components_v2_payload(text) do
    %{
      flags: @components_v2_flag,
      allowed_mentions: :none,
      components: [
        %{
          type: @container_type,
          components: [
            %{
              type: @text_display_type,
              content: text
            }
          ]
        }
      ]
    }
  end
end
