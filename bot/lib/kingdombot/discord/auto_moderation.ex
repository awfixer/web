defmodule Kingdombot.Discord.AutoModeration do
  @moduledoc """
  Auto-moderation orchestration built on the vendored Nostrum client.

  Covers the complete Discord Auto Moderation API (rules, triggers, actions
  including quarantine/BLOCK_MEMBER_INTERACTION, audit-log reasons), provides
  recommended rule presets for effective server moderation, and handles
  gateway Auto Moderation action/rule events.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, ModerationLog, Quarantine}

  @default_reason "Auto moderation configuration by Kingdombot"
  @default_block_message "That message isn't allowed in this server."
  @default_invite_message "Invite links aren't allowed in this server."
  @default_invite_keywords ["*discord.gg/*", "*discord.com/invite/*", "*discordapp.com/invite/*"]
  @default_invite_regexes [
    "(?i)discord(?:app)?\\.com/invite/[a-z0-9-]+",
    "(?i)discord\\.gg/[a-z0-9-]+"
  ]

  # --- Rule CRUD -------------------------------------------------------------

  @spec rules(integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def rules(guild_id, opts \\ []) do
    api(opts).get_auto_moderation_rules(guild_id)
  end

  @spec rule(integer(), integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def rule(guild_id, rule_id, opts \\ []) do
    api(opts).get_auto_moderation_rule(guild_id, rule_id)
  end

  @spec create_rule(integer(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def create_rule(guild_id, options, opts \\ []) do
    api(opts).create_auto_moderation_rule(guild_id, options, reason(opts))
  end

  @spec modify_rule(integer(), integer(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def modify_rule(guild_id, rule_id, options, opts \\ []) do
    api(opts).modify_auto_moderation_rule(guild_id, rule_id, options, reason(opts))
  end

  @spec delete_rule(integer(), integer(), keyword()) :: :ok | {:error, term()}
  def delete_rule(guild_id, rule_id, opts \\ []) do
    api(opts).delete_auto_moderation_rule(guild_id, rule_id, reason(opts))
  end

  @spec enable_rule(integer(), integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def enable_rule(guild_id, rule_id, opts \\ []) do
    modify_rule(guild_id, rule_id, %{enabled: true}, opts)
  end

  @spec disable_rule(integer(), integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def disable_rule(guild_id, rule_id, opts \\ []) do
    modify_rule(guild_id, rule_id, %{enabled: false}, opts)
  end

  # --- Trigger/action builders (delegated to the vendored client) -----------

  def block_message_action(custom_message \\ nil),
    do: Nostrum.Api.AutoModeration.block_message_action(custom_message)

  defdelegate send_alert_message_action(channel_id),
    to: Nostrum.Api.AutoModeration,
    as: :send_alert_message_action

  defdelegate timeout_action(duration_seconds),
    to: Nostrum.Api.AutoModeration,
    as: :timeout_action

  defdelegate block_member_interaction_action(),
    to: Nostrum.Api.AutoModeration,
    as: :block_member_interaction_action

  defdelegate quarantine_action(),
    to: Nostrum.Api.AutoModeration,
    as: :quarantine_action

  defdelegate keyword_trigger(keywords),
    to: Nostrum.Api.AutoModeration,
    as: :keyword_trigger

  def keyword_trigger(keywords, opts),
    do: Nostrum.Api.AutoModeration.keyword_trigger(keywords, opts)

  def keyword_preset_trigger(presets, opts \\ []),
    do: Nostrum.Api.AutoModeration.keyword_preset_trigger(presets, opts)

  def mention_spam_trigger(total_limit, opts \\ []),
    do: Nostrum.Api.AutoModeration.mention_spam_trigger(total_limit, opts)

  def member_profile_trigger(keywords, opts \\ []),
    do: Nostrum.Api.AutoModeration.member_profile_trigger(keywords, opts)

  defdelegate spam_trigger(),
    to: Nostrum.Api.AutoModeration,
    as: :spam_trigger

  # --- Recommended rules -----------------------------------------------------

  @doc """
  Returns complete auto-moderation rule payloads covering common abuse:
  spam, mention spam, profanity/presets, invite links, and optional member
  profile quarantine.

  Options:
    * `:alert_channel_id` - add `SEND_ALERT_MESSAGE` to a log channel
    * `:block_message` - custom block explanation (default tailored per rule)
    * `:invite_keywords` / `:invite_regexes` - customize the invite rule
    * `:allow_list` - allow-list entries for keyword presets
    * `:mention_total_limit` - max unique mentions (default 5)
    * `:mention_timeout_seconds` - timeout for mention spam (default 600, set 0 to omit)
    * `:exempt_roles` / `:exempt_channels` - exemption IDs for every rule
    * `:profile_keywords` / `:profile_regexes` - when present, add a
      `MEMBER_PROFILE` rule with `BLOCK_MEMBER_INTERACTION` (quarantine)
  """
  @spec recommended_rules(keyword()) :: [map()]
  def recommended_rules(opts \\ []) do
    alert = alert_action(opts)
    exempt = exemption_options(opts)
    block_message = Keyword.get(opts, :block_message, @default_block_message)

    base_rules = [
      Nostrum.Api.AutoModeration.new_rule(
        "Kingdombot: Spam",
        3,
        spam_trigger(),
        [block_message_action(block_message)] ++ alert,
        exempt
      ),
      mention_spam_rule(opts, alert, exempt),
      keyword_preset_rule(opts, alert, exempt),
      invite_link_rule(opts, alert, exempt)
    ]

    case member_profile_rule(opts, alert, exempt) do
      nil -> base_rules
      rule -> base_rules ++ [rule]
    end
  end

  defp mention_spam_rule(opts, alert, exempt) do
    limit = Keyword.get(opts, :mention_total_limit, 5)
    timeout_seconds = Keyword.get(opts, :mention_timeout_seconds, 600)

    actions =
      [
        block_message_action(Keyword.get(opts, :block_message, @default_block_message))
      ] ++
        if(is_integer(timeout_seconds) and timeout_seconds > 0,
          do: [timeout_action(timeout_seconds)],
          else: []
        ) ++ alert

    metadata =
      mention_spam_trigger(limit, mention_raid_protection_enabled: true)

    Nostrum.Api.AutoModeration.new_rule(
      "Kingdombot: Mention spam",
      5,
      metadata,
      actions,
      exempt
    )
  end

  defp keyword_preset_rule(opts, alert, exempt) do
    metadata =
      keyword_preset_trigger([1, 2, 3],
        allow_list: Keyword.get(opts, :allow_list, [])
      )

    actions =
      [block_message_action(Keyword.get(opts, :block_message, @default_block_message))] ++
        alert

    Nostrum.Api.AutoModeration.new_rule(
      "Kingdombot: Profanity and slurs",
      4,
      metadata,
      actions,
      exempt
    )
  end

  defp invite_link_rule(opts, alert, exempt) do
    keywords = Keyword.get(opts, :invite_keywords, @default_invite_keywords)
    regexes = Keyword.get(opts, :invite_regexes, @default_invite_regexes)

    metadata =
      keyword_trigger(keywords, regex_patterns: regexes)

    actions =
      [block_message_action(Keyword.get(opts, :block_message, @default_invite_message))] ++
        alert

    Nostrum.Api.AutoModeration.new_rule(
      "Kingdombot: Invite links",
      1,
      metadata,
      actions,
      exempt
    )
  end

  defp member_profile_rule(opts, alert, exempt) do
    keywords = Keyword.get(opts, :profile_keywords, [])
    regexes = Keyword.get(opts, :profile_regexes, [])

    if keywords == [] and regexes == [] do
      nil
    else
      metadata = member_profile_trigger(keywords, regex_patterns: regexes)

      actions = [block_member_interaction_action()] ++ alert

      Nostrum.Api.AutoModeration.new_rule(
        "Kingdombot: Member profile",
        6,
        metadata,
        actions,
        Map.put(exempt, :event_type, 2)
      )
    end
  end

  defp alert_action(opts) do
    case Keyword.get(opts, :alert_channel_id) do
      nil -> []
      channel_id -> [send_alert_message_action(channel_id)]
    end
  end

  defp exemption_options(opts) do
    %{
      enabled: Keyword.get(opts, :enabled, true),
      exempt_roles: Keyword.get(opts, :exempt_roles, []),
      exempt_channels: Keyword.get(opts, :exempt_channels, [])
    }
  end

  @doc """
  Creates or updates `rules` in a guild by matching rule names.

  Returns `{:ok, %{created: [name], updated: [name]}}` or `{:error, {name, reason}}`.
  """
  @spec ensure_rules(integer(), [map()], keyword()) ::
          {:ok, %{created: [String.t()], updated: [String.t()]}} | {:error, term()}
  def ensure_rules(guild_id, rules, opts \\ []) when is_list(rules) do
    with {:ok, existing_rules} <- rules(guild_id, opts) do
      existing_by_name = Map.new(existing_rules, &{Map.get(&1, :name), &1})

      rules
      |> Enum.reduce_while({:ok, %{created: [], updated: []}}, fn rule, {:ok, acc} ->
        name = Map.get(rule, :name)

        result =
          case Map.get(existing_by_name, name) do
            nil ->
              case create_rule(guild_id, rule, opts) do
                {:ok, _created} -> {:ok, :created}
                {:error, reason} -> {:error, reason}
              end

            %{id: rule_id} ->
              case modify_rule(guild_id, rule_id, rule, opts) do
                {:ok, _updated} -> {:ok, :updated}
                {:error, reason} -> {:error, reason}
              end
          end

        case result do
          {:ok, :created} ->
            {:cont, {:ok, %{acc | created: acc.created ++ [name]}}}

          {:ok, :updated} ->
            {:cont, {:ok, %{acc | updated: acc.updated ++ [name]}}}

          {:error, reason} ->
            {:halt, {:error, {name, reason}}}
        end
      end)
    end
  end

  @doc "Ensures the `recommended_rules/1` presets exist in the guild."
  @spec ensure_recommended_rules(integer(), keyword()) ::
          {:ok, %{created: [String.t()], updated: [String.t()]}} | {:error, term()}
  def ensure_recommended_rules(guild_id, opts \\ []) do
    ensure_rules(guild_id, recommended_rules(opts), opts)
  end

  # --- Gateway event handling ------------------------------------------------

  @doc """
  Handles an `AUTO_MODERATION_ACTION_EXECUTION` gateway event (or legacy
  `AUTO_MODERATION_RULE_EXECUTION`), recording telemetry and optionally
  applying Kingdombot's own quarantine role when `quarantine: true` is passed.
  """
  @spec handle_action_execution(map() | struct(), keyword()) :: :ok
  def handle_action_execution(execution, opts \\ []) when is_map(execution) do
    summary = execution_summary(execution)

    Logger.info(
      "Auto moderation action executed",
      discord_source: "gateway",
      discord_guild_id: summary.guild_id,
      discord_user_id: summary.user_id,
      discord_operation: "auto_moderation_execution"
    )

    Kingdombot.Sentry.add_breadcrumb(
      "discord.auto_moderation",
      "Auto moderation action executed",
      %{
        guild_id: summary.guild_id,
        user_id: summary.user_id,
        rule_id: summary.rule_id,
        action_type: summary.action_type,
        trigger_type: summary.rule_trigger_type
      }
    )

    Kingdombot.Sentry.count("discord.auto_moderation.executions", %{
      action_type: to_string(summary.action_type),
      trigger_type: to_string(summary.rule_trigger_type)
    })

    unless Keyword.get(opts, :log, true) == false do
      ModerationLog.auto_moderation_execution(summary, opts)
    end

    if Keyword.get(opts, :quarantine, false) and summary.action_type == 4 do
      quarantine_opts =
        opts
        |> Keyword.put(
          :reason,
          "Auto moderation quarantine (rule #{summary.rule_id})"
        )

      case Quarantine.quarantine(summary.guild_id, summary.user_id, quarantine_opts) do
        {:ok, _record} ->
          :ok

        {:error, reason} ->
          Logger.warning(
            "Could not apply Kingdombot quarantine for auto moderation user #{summary.user_id}: #{inspect(reason)}"
          )

          :ok
      end
    end

    :ok
  end

  @doc "Handles Auto Moderation rule create/update/delete gateway events."
  @spec handle_rule_event(atom(), map() | struct(), keyword()) :: :ok
  def handle_rule_event(event, rule, opts \\ []) when event in [:created, :updated, :deleted] do
    guild_id = Map.get(rule, :guild_id)
    rule_id = Map.get(rule, :id)
    name = Map.get(rule, :name)

    Logger.info(
      "Auto moderation rule #{event}: #{name} (#{rule_id})",
      discord_source: "gateway",
      discord_guild_id: guild_id,
      discord_operation: "auto_moderation_rule_#{event}"
    )

    Kingdombot.Sentry.count("discord.auto_moderation.rules", %{event: to_string(event)})

    if Keyword.get(opts, :log, false) do
      :ok
    end

    :ok
  end

  defp execution_summary(execution) do
    action = fetch(execution, :action)

    %{
      guild_id: fetch(execution, :guild_id),
      action_type: action_type(action),
      rule_id: fetch(execution, :rule_id),
      rule_trigger_type: fetch(execution, :rule_trigger_type),
      user_id: fetch(execution, :user_id),
      channel_id: fetch(execution, :channel_id),
      message_id: fetch(execution, :message_id),
      alert_system_message_id: fetch(execution, :alert_system_message_id),
      content: fetch(execution, :content),
      matched_keyword: fetch(execution, :matched_keyword),
      matched_content: fetch(execution, :matched_content)
    }
  end

  defp action_type(%{type: type}), do: type
  defp action_type(%{"type" => type}), do: type
  defp action_type(_action), do: nil

  defp fetch(map, key) do
    case Map.fetch(map, key) do
      {:ok, value} -> value
      :error -> Map.get(map, Atom.to_string(key))
    end
  end

  defp api(opts),
    do: Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

  defp reason(opts), do: Keyword.get(opts, :reason, @default_reason)
end
