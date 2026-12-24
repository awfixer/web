defmodule Kingdombot.Discord.ModerationLog do
  @moduledoc """
  Shared moderator-only audit log channel.

  `1536934922831401125` is the single moderator-only log channel used by the
  bot: SpamTrap posts ban logs there and moderation actions (quarantine,
  unquarantine, timeout, Auto Moderation executions) post Components V2 entries
  there as well. Keep all moderator audit logging pointed at this channel.
  """

  require Logger

  alias Kingdombot.Discord.DiscordApi

  @moderator_channel_id 1_536_934_922_831_401_125
  @components_v2_flag 32_768
  @container_type 17
  @text_display_type 10

  @doc "The shared moderator-only log channel ID."
  @spec channel_id() :: integer()
  def channel_id, do: @moderator_channel_id

  @doc "Builds a Components V2 text container payload."
  @spec payload(String.t()) :: map()
  def payload(text) when is_binary(text) do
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

  @doc "Posts a plain audit entry to the moderator-only channel."
  @spec log(String.t(), keyword()) :: :ok | :error
  def log(text, opts \\ []) when is_binary(text) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

    try do
      case api.create_message(@moderator_channel_id, payload(text)) do
        {:ok, _message} ->
          :ok

        :ok ->
          :ok

        {:ok} ->
          :ok

        {:error, reason} ->
          Logger.error(
            "Failed to post moderation log to channel #{@moderator_channel_id}: #{inspect(reason)}"
          )

          :error

        other ->
          Logger.error(
            "Failed to post moderation log to channel #{@moderator_channel_id}: #{inspect(other)}"
          )

          :error
      end
    rescue
      exception ->
        Logger.error(
          "Failed to post moderation log to channel #{@moderator_channel_id}: #{Exception.message(exception)}"
        )

        :error
    catch
      kind, reason ->
        Logger.error(
          "Failed to post moderation log to channel #{@moderator_channel_id}: #{inspect({kind, reason})}"
        )

        :error
    end
  end

  @doc "Posts a quarantine-applied audit entry."
  @spec quarantine_applied(map(), keyword()) :: :ok | :error
  def quarantine_applied(record, opts \\ []) when is_map(record) do
    timeout_seconds =
      Keyword.get(opts, :duration_seconds) || Keyword.get(opts, :timeout_seconds)

    lines = [
      "**Quarantine applied**",
      "",
      "**User:** #{user_label(Map.get(record, :user_id))}",
      "**Moderator:** #{moderator_label(opts)}",
      "**Reason:** #{reason(opts, "No reason provided")}",
      "**Saved roles:** #{role_list(Map.get(record, :previous_roles, []))}",
      "**Timeout:** #{timeout_label(timeout_seconds)}",
      "**Time:** #{timestamp(Keyword.get(opts, :now))}"
    ]

    log(Enum.join(lines, "\n"), opts)
  end

  @doc "Posts a quarantine-released audit entry."
  @spec quarantine_released(map(), keyword()) :: :ok | :error
  def quarantine_released(record, opts \\ []) when is_map(record) do
    lines = [
      "**Quarantine released**",
      "",
      "**User:** #{user_label(Map.get(record, :user_id))}",
      "**Moderator:** #{moderator_label(opts)}",
      "**Reason:** #{reason(opts, "No reason provided")}",
      "**Restored roles:** #{role_list(Map.get(record, :previous_roles, []))}",
      "**Time:** #{timestamp(Keyword.get(opts, :now))}"
    ]

    log(Enum.join(lines, "\n"), opts)
  end

  @doc "Posts a timeout audit entry."
  @spec timeout_applied(integer(), pos_integer(), String.t() | nil, keyword()) ::
          :ok | :error
  def timeout_applied(user_id, duration_seconds, reason, opts \\ []) do
    lines = [
      "**Member timed out**",
      "",
      "**User:** #{user_label(user_id)}",
      "**Moderator:** #{moderator_label(opts)}",
      "**Duration:** #{timeout_label(duration_seconds)}",
      "**Reason:** #{reason(reason)}",
      "**Time:** #{timestamp(Keyword.get(opts, :now))}"
    ]

    log(Enum.join(lines, "\n"), opts)
  end

  @doc "Posts an Auto Moderation action-execution audit entry."
  @spec auto_moderation_execution(map(), keyword()) :: :ok | :error
  def auto_moderation_execution(execution, opts \\ []) when is_map(execution) do
    lines = [
      "**Auto Moderation action executed**",
      "",
      "**User:** #{user_label(fetch(execution, :user_id))}",
      "**Action:** #{action_label(fetch(execution, :action_type))}",
      "**Rule:** #{rule_label(fetch(execution, :rule_id), fetch(execution, :rule_trigger_type))}",
      "**Channel:** #{channel_label(fetch(execution, :channel_id))}",
      "**Message:** #{message_label(fetch(execution, :message_id))}",
      "**Matched keyword:** #{value_label(fetch(execution, :matched_keyword))}",
      "**Matched content:** #{value_label(fetch(execution, :matched_content))}",
      "**Time:** #{timestamp(Keyword.get(opts, :now))}"
    ]

    log(Enum.join(lines, "\n"), opts)
  end

  defp user_label(user_id) when is_integer(user_id), do: "<@#{user_id}> (`#{user_id}`)"
  defp user_label(user_id) when is_binary(user_id), do: user_label(parse_id(user_id))
  defp user_label(_user_id), do: "unknown"

  defp moderator_label(opts) do
    case Keyword.get(opts, :moderator_id) do
      id when is_integer(id) and id > 0 -> "<@#{id}> (`#{id}`)"
      id when is_binary(id) and id != "" -> moderator_label(moderator_id: parse_id(id))
      _other -> "Auto moderation"
    end
  end

  defp role_list([]), do: "none"
  defp role_list(roles) when is_list(roles), do: Enum.map_join(roles, ", ", &"<@&#{&1}>")
  defp role_list(_roles), do: "none"

  defp timeout_label(nil), do: "none"
  defp timeout_label(0), do: "none"

  defp timeout_label(seconds) when is_integer(seconds) do
    minutes = div(seconds + 59, 60)
    "#{seconds}s (#{minutes} minute(s))"
  end

  defp timeout_label(other), do: inspect(other)

  defp reason(opts, default) when is_list(opts), do: reason(Keyword.get(opts, :reason), default)

  defp reason(value, default) when value in [nil, ""], do: default
  defp reason(value, _default) when is_binary(value), do: value
  defp reason(value, _default), do: inspect(value)

  defp reason(value), do: reason(value, "No reason provided")

  defp timestamp(nil), do: "<t:#{DateTime.to_unix(DateTime.utc_now(), :second)}:f>"
  defp timestamp(seconds) when is_integer(seconds), do: "<t:#{seconds}:f>"
  defp timestamp(%DateTime{} = dt), do: "<t:#{DateTime.to_unix(dt, :second)}:f>"

  defp action_label(1), do: "Block message"
  defp action_label(2), do: "Send alert message"
  defp action_label(3), do: "Timeout"
  defp action_label(4), do: "Block member interaction / quarantine"
  defp action_label(other), do: "Action #{inspect(other)}"

  defp rule_label(rule_id, trigger_type) do
    "`#{value_label(rule_id)}` (trigger #{value_label(trigger_type)})"
  end

  defp channel_label(nil), do: "none"
  defp channel_label(channel_id), do: "<##{channel_id}> (`#{channel_id}`)"

  defp message_label(nil), do: "none"
  defp message_label(message_id), do: "`#{message_id}`"

  defp value_label(nil), do: "none"
  defp value_label(value) when is_binary(value), do: "`#{value}`"
  defp value_label(value), do: to_string(value)

  defp fetch(map, key) do
    case Map.fetch(map, key) do
      {:ok, value} -> value
      :error -> Map.get(map, Atom.to_string(key))
    end
  end

  defp parse_id(id) do
    case Integer.parse(to_string(id)) do
      {integer, _rest} -> integer
      :error -> 0
    end
  end
end
