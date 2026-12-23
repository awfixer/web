defmodule Nostrum.Api.AutoModeration do
  @moduledoc """
  Functions for interacting with the Discord API's auto-moderation endpoints.

  See: https://discord.com/developers/docs/resources/auto-moderation

  All rule endpoints accept an optional audit-log reason. The rule builders in
  this module cover every documented trigger type, trigger metadata field,
  action type, and action metadata field, including the `BLOCK_MEMBER_INTERACTION`
  (quarantine) action and custom block messages.
  """
  @moduledoc since: "0.10.1"
  alias Nostrum.Api
  alias Nostrum.Api.Helpers
  alias Nostrum.Constants
  alias Nostrum.Snowflake
  alias Nostrum.Struct.AutoModerationRule
  alias Nostrum.Struct.Guild
  alias Nostrum.Struct.Guild.AuditLogEntry

  @max_timeout_seconds 2_419_200
  @max_custom_message_length 150
  @max_bulk_ban_users 200

  @doc """
  Create a new auto-moderation rule for a guild.

  ## Options
    * `:name` (`t:String.t/0`) - The name of the rule.
    * `:event_type` (`t:AutoModerationRule.event_type/0`) - The type of event that triggers the rule.
      - `1` `MESSAGE_SEND`, `2` `MEMBER_UPDATE`.
    * `:trigger_type` (`t:AutoModerationRule.trigger_type/0`) - The type of content that triggers the rule.
    * `:trigger_metadata` (`t:Nostrum.Struct.AutoModerationRule.TriggerMetadata.t/0` or map) - The metadata associated with the rule trigger.
      - optional, based on the `:trigger_type`.
    * `:actions` (`t:AutoModerationRule.actions/0`) - The actions to take when the rule is triggered.
    * `:enabled` (`t:AutoModerationRule.enabled/0`) - Whether the rule is enabled or not.
      - optional, defaults to `false`.
    * `:exempt_roles` - (`t:AutoModerationRule.exempt_roles/0`) - A list of role id's that are exempt from the rule.
      - optional, defaults to `[]`, maximum of 20.
    * `:exempt_channels` - (`t:AutoModerationRule.exempt_channels/0`) - A list of channel id's that are exempt from the rule.
      - optional, defaults to `[]`, maximum of 50.
    * `reason` - Optional audit log reason.
  """
  @doc since: "1.x.x"
  @spec create_rule(Guild.id(), Api.options(), AuditLogEntry.reason() | nil) ::
          {:ok, AutoModerationRule.t()} | Api.error()
  def create_rule(guild_id, options, reason \\ nil)

  def create_rule(guild_id, options, reason) when is_list(options),
    do: create_rule(guild_id, Map.new(options), reason)

  def create_rule(guild_id, %{} = options, reason) do
    %{
      method: :post,
      route: Constants.guild_auto_moderation_rule(guild_id),
      body: options,
      params: [],
      headers: Helpers.maybe_add_reason(reason)
    }
    |> Api.request()
    |> Helpers.handle_request_with_decode({:struct, AutoModerationRule})
  end

  @doc """
  Delete an auto-moderation rule for a guild.

  An optional audit log `reason` is supported by Discord.
  """
  @doc since: "1.x.x"
  @spec delete_rule(Guild.id(), AutoModerationRule.id(), AuditLogEntry.reason() | nil) ::
          {:ok} | Api.error()
  def delete_rule(guild_id, rule_id, reason \\ nil) do
    %{
      method: :delete,
      route: Constants.guild_auto_moderation_rule(guild_id, rule_id),
      body: "",
      params: [],
      headers: Helpers.maybe_add_reason(reason)
    }
    |> Api.request()
  end

  @doc """
  Get a list of all auto-moderation rules for a guild.
  """
  @doc since: "1.x.x"
  @spec rules(Guild.id()) :: {:ok, [AutoModerationRule.t()]} | Api.error()
  def rules(guild_id) do
    Api.request(:get, Constants.guild_auto_moderation_rule(guild_id))
    |> Helpers.handle_request_with_decode({:list, {:struct, AutoModerationRule}})
  end

  @doc "Alias for `rules/1`."
  @spec list_rules(Guild.id()) :: {:ok, [AutoModerationRule.t()]} | Api.error()
  def list_rules(guild_id), do: rules(guild_id)

  @doc """
  Get a single auto-moderation rule for a guild.
  """
  @doc since: "1.x.x"
  @spec rule(Guild.id(), AutoModerationRule.id()) ::
          {:ok, AutoModerationRule.t()} | Api.error()
  def rule(guild_id, rule_id) do
    Api.request(:get, Constants.guild_auto_moderation_rule(guild_id, rule_id))
    |> Helpers.handle_request_with_decode({:struct, AutoModerationRule})
  end

  @doc "Alias for `rule/2`."
  @spec get_rule(Guild.id(), AutoModerationRule.id()) ::
          {:ok, AutoModerationRule.t()} | Api.error()
  def get_rule(guild_id, rule_id), do: rule(guild_id, rule_id)

  @doc """
  Modify an auto-moderation rule for a guild.

  Takes the same options as `create_rule/3`, however all fields are optional.
  An optional audit log `reason` is supported by Discord.
  """
  @doc since: "1.x.x"
  @spec modify_rule(
          Guild.id(),
          AutoModerationRule.id(),
          Api.options(),
          AuditLogEntry.reason() | nil
        ) :: {:ok, AutoModerationRule.t()} | Api.error()
  def modify_rule(guild_id, rule_id, options, reason \\ nil)

  def modify_rule(guild_id, rule_id, options, reason) when is_list(options),
    do: modify_rule(guild_id, rule_id, Map.new(options), reason)

  def modify_rule(guild_id, rule_id, %{} = options, reason) do
    %{
      method: :patch,
      route: Constants.guild_auto_moderation_rule(guild_id, rule_id),
      body: options,
      params: [],
      headers: Helpers.maybe_add_reason(reason)
    }
    |> Api.request()
    |> Helpers.handle_request_with_decode({:struct, AutoModerationRule})
  end

  @doc "Enables an auto-moderation rule."
  @spec enable_rule(Guild.id(), AutoModerationRule.id(), AuditLogEntry.reason() | nil) ::
          {:ok, AutoModerationRule.t()} | Api.error()
  def enable_rule(guild_id, rule_id, reason \\ nil),
    do: modify_rule(guild_id, rule_id, %{enabled: true}, reason)

  @doc "Disables an auto-moderation rule."
  @spec disable_rule(Guild.id(), AutoModerationRule.id(), AuditLogEntry.reason() | nil) ::
          {:ok, AutoModerationRule.t()} | Api.error()
  def disable_rule(guild_id, rule_id, reason \\ nil),
    do: modify_rule(guild_id, rule_id, %{enabled: false}, reason)

  @doc """
  Builds a `BLOCK_MESSAGE` action.

  `custom_message` is shown to members when their message is blocked. It may be
  at most 150 characters and is optional.
  """
  @spec block_message_action(String.t() | nil) :: map()
  def block_message_action(custom_message \\ nil)
  def block_message_action(nil), do: %{type: 1}

  def block_message_action(custom_message) when is_binary(custom_message) do
    if String.length(custom_message) > @max_custom_message_length do
      raise ArgumentError,
            "custom_message must be at most #{@max_custom_message_length} characters"
    end

    %{type: 1, metadata: %{custom_message: custom_message}}
  end

  @doc "Builds a `SEND_ALERT_MESSAGE` action logging to `channel_id`."
  @spec send_alert_message_action(Snowflake.t() | String.t()) :: map()
  def send_alert_message_action(channel_id) do
    %{type: 2, metadata: %{channel_id: channel_id}}
  end

  @doc """
  Builds a `TIMEOUT` action with `duration_seconds` in `1..2419200`.

  A timeout action can only be configured for `KEYWORD` and `MENTION_SPAM`
  rules and requires the `MODERATE_MEMBERS` permission.
  """
  @spec timeout_action(1..2_419_200) :: map()
  def timeout_action(duration_seconds)
      when is_integer(duration_seconds) and duration_seconds in 1..@max_timeout_seconds do
    %{type: 3, metadata: %{duration_seconds: duration_seconds}}
  end

  def timeout_action(_), do: raise(ArgumentError, "duration_seconds must be 1..2419200")

  @doc """
  Builds a `BLOCK_MEMBER_INTERACTION` (quarantine) action.

  Prevents a member from using text, voice, or other interactions.
  """
  @spec block_member_interaction_action() :: map()
  def block_member_interaction_action, do: %{type: 4}

  @doc "Alias for `block_member_interaction_action/0`."
  @spec quarantine_action() :: map()
  def quarantine_action, do: block_member_interaction_action()

  @doc """
  Builds `KEYWORD` trigger metadata from a list of keywords.

  Options: `:regex_patterns` (max 10) and `:allow_list` (max 100).
  """
  @spec keyword_trigger([String.t()], keyword() | map()) :: map()
  def keyword_trigger(keywords, opts \\ []) when is_list(keywords) do
    opts = Map.new(opts)

    %{keyword_filter: keywords}
    |> maybe_put(:regex_patterns, Map.get(opts, :regex_patterns))
    |> maybe_put(:allow_list, Map.get(opts, :allow_list))
  end

  @doc """
  Builds `KEYWORD_PRESET` trigger metadata from preset values (`1` profanity,
  `2` sexual content, `3` slurs). Option: `:allow_list` (max 1000).
  """
  @spec keyword_preset_trigger([1..3], keyword() | map()) :: map()
  def keyword_preset_trigger(presets, opts \\ []) when is_list(presets) do
    opts = Map.new(opts)

    %{presets: presets}
    |> maybe_put(:allow_list, Map.get(opts, :allow_list))
  end

  @doc """
  Builds `MENTION_SPAM` trigger metadata.

  Option: `:mention_raid_protection_enabled` (boolean).
  """
  @spec mention_spam_trigger(1..50, keyword() | map()) :: map()
  def mention_spam_trigger(total_limit, opts \\ [])
      when is_integer(total_limit) and total_limit in 1..50 do
    opts = Map.new(opts)

    %{mention_total_limit: total_limit}
    |> maybe_put(
      :mention_raid_protection_enabled,
      Map.get(opts, :mention_raid_protection_enabled)
    )
  end

  @doc """
  Builds `MEMBER_PROFILE` trigger metadata.

  Options: `:regex_patterns` (max 10) and `:allow_list` (max 100).
  """
  @spec member_profile_trigger([String.t()], keyword() | map()) :: map()
  def member_profile_trigger(keywords, opts \\ []) when is_list(keywords) do
    opts = Map.new(opts)

    %{keyword_filter: keywords}
    |> maybe_put(:regex_patterns, Map.get(opts, :regex_patterns))
    |> maybe_put(:allow_list, Map.get(opts, :allow_list))
  end

  @doc "Builds `SPAM` trigger metadata (empty)."
  @spec spam_trigger() :: map()
  def spam_trigger, do: %{}

  @doc """
  Builds a complete rule payload map for `create_rule/3`.

  Defaults: `event_type: 1` (`MESSAGE_SEND`), `enabled: true`,
  `exempt_roles: []`, `exempt_channels: []`. Extra options override defaults.
  """
  @spec new_rule(
          String.t(),
          AutoModerationRule.trigger_type(),
          map(),
          [map()],
          keyword() | map()
        ) :: map()
  def new_rule(name, trigger_type, trigger_metadata, actions, opts \\ [])
      when is_binary(name) and is_list(actions) do
    defaults = %{
      name: name,
      event_type: 1,
      trigger_type: trigger_type,
      trigger_metadata: trigger_metadata,
      actions: actions,
      enabled: true,
      exempt_roles: [],
      exempt_channels: []
    }

    Map.merge(defaults, Map.new(opts))
  end

  @doc """
  Validates and builds a `Bulk Ban` endpoint body (Discord supports up to 200
  user ids). Helper for moderation code.
  """
  @spec bulk_ban_body([Snowflake.t()], keyword() | map()) :: map()
  def bulk_ban_body(user_ids, opts \\ []) when is_list(user_ids) do
    if user_ids == [] or length(user_ids) > @max_bulk_ban_users do
      raise ArgumentError, "user_ids must contain 1..#{@max_bulk_ban_users} user IDs"
    end

    Map.merge(Map.new(opts), %{user_ids: user_ids})
  end

  defp maybe_put(map, _key, nil), do: map
  defp maybe_put(map, key, value), do: Map.put(map, key, value)
end
