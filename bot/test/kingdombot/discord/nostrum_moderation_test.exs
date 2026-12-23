defmodule Kingdombot.Discord.NostrumModerationTest do
  use ExUnit.Case, async: true

  import Bitwise

  alias Nostrum.Api
  alias Nostrum.Constants
  alias Nostrum.Shard.Dispatch
  alias Nostrum.Struct.AutoModerationRule
  alias Nostrum.Struct.AutoModerationRule.{Action, ActionMetadata, TriggerMetadata}
  alias Nostrum.Struct.Event.AutoModerationRuleExecute
  alias Nostrum.Struct.Guild.Member
  alias Nostrum.Struct.Guild.Member.Flags

  test "exposes auto moderation routes" do
    assert Constants.guild_auto_moderation_rule(10) == "/guilds/10/auto-moderation/rules"
    assert Constants.guild_auto_moderation_rule(10, 20) == "/guilds/10/auto-moderation/rules/20"
    assert Constants.guild_members_search(10) == "/guilds/10/members/search"
    assert Constants.guild_bulk_ban(10) == "/guilds/10/bulk-ban"
  end

  test "auto moderation builders cover all triggers and actions" do
    assert Api.AutoModeration.spam_trigger() == %{}

    assert Api.AutoModeration.keyword_trigger(["cat", "dog"],
             regex_patterns: ["c.t"],
             allow_list: ["catfish"]
           ) == %{
             keyword_filter: ["cat", "dog"],
             regex_patterns: ["c.t"],
             allow_list: ["catfish"]
           }

    assert Api.AutoModeration.keyword_preset_trigger([1, 2, 3], allow_list: ["ok"]) == %{
             presets: [1, 2, 3],
             allow_list: ["ok"]
           }

    assert Api.AutoModeration.mention_spam_trigger(5,
             mention_raid_protection_enabled: true
           ) == %{mention_total_limit: 5, mention_raid_protection_enabled: true}

    assert Api.AutoModeration.member_profile_trigger(["bad"],
             regex_patterns: ["evil"],
             allow_list: []
           ) == %{keyword_filter: ["bad"], regex_patterns: ["evil"], allow_list: []}

    assert Api.AutoModeration.block_message_action() == %{type: 1}

    assert Api.AutoModeration.block_message_action("No") == %{
             type: 1,
             metadata: %{custom_message: "No"}
           }

    assert_raise ArgumentError, fn ->
      Api.AutoModeration.block_message_action(String.duplicate("x", 151))
    end

    assert Api.AutoModeration.send_alert_message_action(99) == %{
             type: 2,
             metadata: %{channel_id: 99}
           }

    assert Api.AutoModeration.timeout_action(60) == %{
             type: 3,
             metadata: %{duration_seconds: 60}
           }

    assert_raise ArgumentError, fn -> Api.AutoModeration.timeout_action(0) end
    assert_raise ArgumentError, fn -> Api.AutoModeration.timeout_action(2_419_201) end

    assert Api.AutoModeration.block_member_interaction_action() == %{type: 4}
    assert Api.AutoModeration.quarantine_action() == %{type: 4}

    assert Api.AutoModeration.new_rule("Rule", 1, Api.AutoModeration.keyword_trigger(["bad"]), [
             Api.AutoModeration.block_message_action("No")
           ]) == %{
             name: "Rule",
             event_type: 1,
             trigger_type: 1,
             trigger_metadata: %{keyword_filter: ["bad"]},
             actions: [%{type: 1, metadata: %{custom_message: "No"}}],
             enabled: true,
             exempt_roles: [],
             exempt_channels: []
           }
  end

  test "auto moderation structs parse all trigger, action, and event fields" do
    rule =
      AutoModerationRule.to_struct(%{
        "id" => "1",
        "guild_id" => "2",
        "name" => "Rule",
        "creator_id" => "3",
        "event_type" => 2,
        "trigger_type" => 6,
        "trigger_metadata" => %{
          "keyword_filter" => ["bad"],
          "regex_patterns" => ["evil"],
          "presets" => [1, 3],
          "allow_list" => ["good"],
          "mention_total_limit" => 10,
          "mention_raid_protection_enabled" => true
        },
        "actions" => [
          %{"type" => 1, "metadata" => %{"custom_message" => "Blocked"}},
          %{"type" => 2, "metadata" => %{"channel_id" => "44"}},
          %{"type" => 3, "metadata" => %{"duration_seconds" => 120}},
          %{"type" => 4}
        ],
        "enabled" => true,
        "exempt_roles" => ["5"],
        "exempt_channels" => ["6"]
      })

    assert rule.event_type == 2
    assert rule.trigger_type == 6
    assert %TriggerMetadata{} = rule.trigger_metadata
    assert rule.trigger_metadata.keyword_filter == ["bad"]
    assert rule.trigger_metadata.regex_patterns == ["evil"]
    assert rule.trigger_metadata.presets == [1, 3]
    assert rule.trigger_metadata.allow_list == ["good"]
    assert rule.trigger_metadata.mention_total_limit == 10
    assert rule.trigger_metadata.mention_raid_protection_enabled == true

    assert [
             %Action{type: 1, metadata: %ActionMetadata{custom_message: "Blocked"}},
             %Action{type: 2, metadata: %ActionMetadata{channel_id: 44}},
             %Action{type: 3, metadata: %ActionMetadata{duration_seconds: 120}},
             %Action{type: 4, metadata: nil}
           ] = rule.actions

    assert rule.exempt_roles == [5]
    assert rule.exempt_channels == [6]
  end

  test "dispatches the real AUTO_MODERATION_ACTION_EXECUTION gateway event" do
    payload = %{
      "guild_id" => "10",
      "action" => %{"type" => 4},
      "rule_id" => "20",
      "rule_trigger_type" => 1,
      "user_id" => "30",
      "content" => "bad",
      "matched_keyword" => "bad",
      "matched_content" => "bad"
    }

    assert {:AUTO_MODERATION_ACTION_EXECUTION, %AutoModerationRuleExecute{} = execution, nil} =
             Dispatch.handle_event(:AUTO_MODERATION_ACTION_EXECUTION, payload, nil)

    assert execution.guild_id == 10
    assert execution.rule_id == 20
    assert execution.user_id == 30
    assert execution.action == %Action{type: 4, metadata: nil}

    assert {:AUTO_MODERATION_RULE_EXECUTION, %AutoModerationRuleExecute{}, nil} =
             Dispatch.handle_event(:AUTO_MODERATION_RULE_EXECUTION, payload, nil)
  end

  test "member timeout and AutoMod quarantine helpers" do
    now = ~U[2026-12-23 12:00:00Z]
    future = DateTime.add(now, 60, :second)
    past = DateTime.add(now, -60, :second)

    assert Member.timed_out?(%Member{communication_disabled_until: future}, now)
    refute Member.timed_out?(%Member{communication_disabled_until: past}, now)
    refute Member.timed_out?(%Member{communication_disabled_until: nil}, now)

    quarantined_flags = Bitwise.bor(1 <<< 7, 1 <<< 10)
    flags = Flags.from_integer(quarantined_flags)

    assert flags.automod_quarantined_username
    assert flags.automod_quarantined_guild_tag
    assert Flags.quarantined?(flags)
    assert Flags.quarantined?(quarantined_flags)
    refute Flags.quarantined?(1 <<< 4)
    assert Flags.to_integer(flags) == quarantined_flags
    assert Member.quarantined?(%Member{flags: quarantined_flags})
    refute Member.quarantined?(%Member{flags: 0})
  end
end
