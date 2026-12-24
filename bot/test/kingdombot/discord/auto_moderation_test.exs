defmodule Kingdombot.Discord.AutoModerationTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.AutoModeration
  alias Kingdombot.Discord.{Quarantine, QuarantineStore}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.AutoModerationRule
  alias Nostrum.Struct.Event.AutoModerationRuleExecute
  alias Nostrum.Struct.Guild.{Member, Role}
  alias Nostrum.Struct.Message

  @guild_id 100
  @rule_id 42
  @channel_id 777
  @user_id 400

  setup do
    TestDiscordApi.reset()
    TestDiscordApi.configure(create_message: {:ok, %Message{id: 1}})
    :ok
  end

  test "recommended rules cover spam, mentions, presets, invites, and optional profile quarantine" do
    rules = AutoModeration.recommended_rules(alert_channel_id: @channel_id)

    assert Enum.map(rules, & &1.name) == [
             "Kingdombot: Spam",
             "Kingdombot: Mention spam",
             "Kingdombot: Profanity and slurs",
             "Kingdombot: Invite links"
           ]

    spam = Enum.find(rules, &(&1.name == "Kingdombot: Spam"))
    assert spam.trigger_type == 3
    assert spam.enabled == true
    assert Enum.map(spam.actions, & &1.type) == [1, 2]
    assert List.last(spam.actions) == %{type: 2, metadata: %{channel_id: @channel_id}}

    mention = Enum.find(rules, &(&1.name == "Kingdombot: Mention spam"))
    assert mention.trigger_metadata.mention_total_limit == 5
    assert mention.trigger_metadata.mention_raid_protection_enabled == true
    assert %{type: 3, metadata: %{duration_seconds: 600}} in mention.actions

    preset = Enum.find(rules, &(&1.name == "Kingdombot: Profanity and slurs"))
    assert preset.trigger_metadata == %{presets: [1, 2, 3], allow_list: []}

    invite = Enum.find(rules, &(&1.name == "Kingdombot: Invite links"))
    assert invite.trigger_type == 1
    assert "*discord.gg/*" in invite.trigger_metadata.keyword_filter
    assert length(invite.trigger_metadata.regex_patterns) == 2

    with_profile =
      AutoModeration.recommended_rules(
        profile_keywords: ["badword"],
        profile_regexes: ["(?i)evil"],
        alert_channel_id: @channel_id
      )

    profile = Enum.find(with_profile, &(&1.name == "Kingdombot: Member profile"))
    assert profile.trigger_type == 6
    assert profile.event_type == 2
    assert profile.trigger_metadata.keyword_filter == ["badword"]
    assert profile.trigger_metadata.regex_patterns == ["(?i)evil"]
    assert Enum.any?(profile.actions, &(&1.type == 4))
  end

  test "ensure_rules creates missing rules and updates existing rules by name" do
    existing = %AutoModerationRule{id: @rule_id, name: "Existing rule"}

    definitions = [
      %{
        name: "Existing rule",
        trigger_type: 3,
        event_type: 1,
        actions: [%{type: 1}],
        enabled: true
      },
      %{name: "New rule", trigger_type: 3, event_type: 1, actions: [%{type: 1}], enabled: true}
    ]

    TestDiscordApi.configure(
      get_auto_moderation_rules: {:ok, [existing]},
      modify_auto_moderation_rule: {:ok, existing},
      create_auto_moderation_rule: {:ok, %AutoModerationRule{id: 43, name: "New rule"}}
    )

    assert {:ok, %{created: ["New rule"], updated: ["Existing rule"]}} =
             AutoModeration.ensure_rules(@guild_id, definitions,
               api: TestDiscordApi,
               reason: "test sync"
             )

    assert TestDiscordApi.calls() == [
             {:get_auto_moderation_rules, [@guild_id]},
             {:modify_auto_moderation_rule,
              [@guild_id, @rule_id, Enum.at(definitions, 0), "test sync"]},
             {:create_auto_moderation_rule, [@guild_id, Enum.at(definitions, 1), "test sync"]}
           ]
  end

  test "handles AUTO_MODERATION_ACTION_EXECUTION structs without crashing" do
    execution = %AutoModerationRuleExecute{
      guild_id: @guild_id,
      user_id: @user_id,
      rule_id: @rule_id,
      rule_trigger_type: 1,
      channel_id: @channel_id,
      message_id: 55,
      content: "badword",
      matched_keyword: "badword",
      matched_content: "badword",
      action: %AutoModerationRule.Action{type: 1, metadata: nil}
    }

    assert :ok = AutoModeration.handle_action_execution(execution)
  end

  test "optionally applies Kingdombot quarantine on BLOCK_MEMBER_INTERACTION actions" do
    store = :"quarantine_store_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({QuarantineStore, name: store, file: nil}, id: store)
    start_supervised!(spec)

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: [@guild_id, 301]}},
      get_roles:
        {:ok,
         [
           %Role{id: @guild_id, name: "@everyone", position: 0, managed: false},
           %Role{id: 900, name: "Quarantined", position: 1, managed: false}
         ]},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [900]}},
      get_guild_channels: {:ok, []}
    )

    execution = %{
      "guild_id" => @guild_id,
      "user_id" => @user_id,
      "rule_id" => @rule_id,
      "rule_trigger_type" => 1,
      "action" => %{"type" => 4}
    }

    assert :ok =
             AutoModeration.handle_action_execution(execution,
               quarantine: true,
               api: TestDiscordApi,
               store: store
             )

    assert Quarantine.quarantined?(@guild_id, @user_id, store: store)
  end
end
