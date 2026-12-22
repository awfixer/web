defmodule Kingdombot.Discord.PermissionsTest do
  use ExUnit.Case, async: true

  import Bitwise

  alias Kingdombot.Discord.Permissions

  @expected_keys ~w(
    CREATE_INSTANT_INVITE
    KICK_MEMBERS
    BAN_MEMBERS
    ADMINISTRATOR
    MANAGE_CHANNELS
    MANAGE_GUILD
    ADD_REACTIONS
    VIEW_AUDIT_LOG
    PRIORITY_SPEAKER
    STREAM
    VIEW_CHANNEL
    SEND_MESSAGES
    SEND_TTS_MESSAGES
    MANAGE_MESSAGES
    EMBED_LINKS
    ATTACH_FILES
    READ_MESSAGE_HISTORY
    MENTION_EVERYONE
    USE_EXTERNAL_EMOJIS
    VIEW_GUILD_INSIGHTS
    CONNECT
    SPEAK
    MUTE_MEMBERS
    DEAFEN_MEMBERS
    MOVE_MEMBERS
    USE_VAD
    CHANGE_NICKNAME
    MANAGE_NICKNAMES
    MANAGE_ROLES
    MANAGE_WEBHOOKS
    MANAGE_GUILD_EXPRESSIONS
    USE_APPLICATION_COMMANDS
    REQUEST_TO_SPEAK
    MANAGE_EVENTS
    MANAGE_THREADS
    CREATE_PUBLIC_THREADS
    CREATE_PRIVATE_THREADS
    USE_EXTERNAL_STICKERS
    SEND_MESSAGES_IN_THREADS
    USE_EMBEDDED_ACTIVITIES
    MODERATE_MEMBERS
    VIEW_CREATOR_MONETIZATION_ANALYTICS
    USE_SOUNDBOARD
    CREATE_GUILD_EXPRESSIONS
    CREATE_EVENTS
    USE_EXTERNAL_SOUNDS
    SEND_VOICE_MESSAGES
    SET_VOICE_CHANNEL_STATUS
    SEND_POLLS
    USE_EXTERNAL_APPS
    PIN_MESSAGES
    BYPASS_SLOWMODE
  )

  test "includes all 52 Discord guild permissions with unique bits" do
    permissions = Permissions.all()

    assert length(permissions) == 52
    assert Enum.map(permissions, & &1.key) == @expected_keys
    assert Enum.map(permissions, & &1.bit) == Enum.uniq(Enum.map(permissions, & &1.bit))
  end

  test "all modal option values fit Discord's component limits and cover every permission" do
    groups = Permissions.groups()
    assert length(groups) == 3

    all_option_values =
      Enum.flat_map(groups, fn group ->
        assert String.length(group.label) <= 45
        assert String.length(group.description) <= 100

        options = Permissions.options_for_group(group)
        assert length(options) <= 25

        Enum.each(options, fn option ->
          assert String.length(option.label) <= 100
          assert String.length(option.value) <= 100

          if description = option[:description] do
            assert String.length(description) <= 100
          end
        end)

        Enum.map(options, & &1.value)
      end)

    assert Enum.all?(@expected_keys, &(&1 in all_option_values))
    assert Enum.all?(Enum.map(Permissions.presets(), & &1.key), &(&1 in all_option_values))
    assert all_option_values == Enum.uniq(all_option_values)
  end

  test "presets are the first options in the first permission group" do
    [first_group | _rest] = Permissions.groups()
    options = Permissions.options_for_group(first_group)

    assert options |> Enum.take(3) |> Enum.map(& &1.value) == [
             "preset_member",
             "preset_moderator",
             "preset_administrator"
           ]
  end

  test "permission labels and descriptions fit select option limits" do
    Enum.each(Permissions.all(), fn permission ->
      assert String.length(permission.label) <= 100
      assert String.length(permission.description) <= 100
    end)

    Enum.each(Permissions.presets(), fn preset ->
      assert String.length(preset.label) <= 100
      assert String.length(preset.description) <= 100
    end)
  end

  test "bitmask combines individual permissions and presets" do
    mask = Permissions.bitmask(["VIEW_CHANNEL", "SEND_MESSAGES"])
    assert mask == bsl(1, 10) + bsl(1, 11)

    admin_mask = Permissions.bitmask(["preset_administrator"])
    assert admin_mask == bsl(1, 3)

    member_mask = Permissions.bitmask(["preset_member"])
    assert band(member_mask, bsl(1, 10)) != 0
    assert band(member_mask, bsl(1, 11)) != 0
    assert band(member_mask, bsl(1, 3)) == 0

    combined = Permissions.bitmask(["preset_member", "BAN_MEMBERS"])
    assert combined == bor(member_mask, bsl(1, 2))

    assert Permissions.bitmask(["NOT_A_PERMISSION"]) == 0
    assert Permissions.labels_for_mask(0) == []
    assert "View Channels" in Permissions.labels_for_mask(mask)
  end
end
