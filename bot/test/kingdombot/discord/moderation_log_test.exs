defmodule Kingdombot.Discord.ModerationLogTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Kingdombot.Discord.{ModerationLog, SpamTrap}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Message

  @log_channel_id 1_536_934_922_831_401_125

  setup do
    TestDiscordApi.reset()
    :ok
  end

  defp created_contents do
    TestDiscordApi.calls()
    |> Enum.map(fn
      {:create_message, [channel_id, payload]} ->
        assert channel_id == @log_channel_id
        assert payload.flags == 32_768
        assert payload.allowed_mentions == :none

        assert [%{type: 17, components: [%{type: 10, content: content}]}] =
                 payload.components

        content

      other ->
        flunk("unexpected Discord API call: #{inspect(other)}")
    end)
  end

  test "uses the shared moderator-only channel also used by SpamTrap" do
    assert ModerationLog.channel_id() == @log_channel_id
    assert SpamTrap.log_channel_id() == ModerationLog.channel_id()
    assert to_string(ModerationLog.channel_id()) == "1536934922831401125"
  end

  test "builds Components V2 log payloads" do
    assert %{
             flags: 32_768,
             allowed_mentions: :none,
             components: [%{type: 17, components: [%{type: 10, content: "hello"}]}]
           } = ModerationLog.payload("hello")
  end

  test "posts quarantine, release, timeout, and AutoMod execution entries" do
    TestDiscordApi.configure(create_message: {:ok, %Message{id: 1}})

    record = %{
      user_id: 400,
      previous_roles: [301, 302]
    }

    ModerationLog.quarantine_applied(record,
      api: TestDiscordApi,
      moderator_id: 777,
      reason: "spam",
      duration_seconds: 3600,
      now: ~U[2026-12-23 12:00:00Z]
    )

    ModerationLog.quarantine_released(record,
      api: TestDiscordApi,
      moderator_id: 777,
      reason: "appeal",
      now: ~U[2026-12-23 12:05:00Z]
    )

    ModerationLog.timeout_applied(400, 900, "cool down",
      api: TestDiscordApi,
      moderator_id: 777
    )

    ModerationLog.auto_moderation_execution(
      %{
        user_id: 400,
        action_type: 4,
        rule_id: 42,
        rule_trigger_type: 1,
        channel_id: 500,
        message_id: nil,
        matched_keyword: "bad",
        matched_content: "bad"
      },
      api: TestDiscordApi
    )

    assert [quarantined, released, timed_out, automod] = created_contents()

    assert quarantined =~ "**Quarantine applied**"
    assert quarantined =~ "**User:** <@400> (`400`)"
    assert quarantined =~ "**Moderator:** <@777> (`777`)"
    assert quarantined =~ "**Reason:** spam"
    assert quarantined =~ "**Saved roles:** <@&301>, <@&302>"
    assert quarantined =~ "**Timeout:** 3600s (60 minute(s))"
    assert quarantined =~ "<t:1798027200:f>"

    assert released =~ "**Quarantine released**"
    assert released =~ "**Restored roles:** <@&301>, <@&302>"
    assert released =~ "**Reason:** appeal"

    assert timed_out =~ "**Member timed out**"
    assert timed_out =~ "**Duration:** 900s (15 minute(s))"
    assert timed_out =~ "**Reason:** cool down"

    assert automod =~ "**Auto Moderation action executed**"
    assert automod =~ "**Action:** Block member interaction / quarantine"
    assert automod =~ "**Rule:** `42` (trigger 1)"
    assert automod =~ "**Channel:** <#500> (`500`)"
    assert automod =~ "**Matched keyword:** `bad`"
  end

  test "logs a failure without raising when posting fails" do
    TestDiscordApi.configure(create_message: {:error, :unavailable})

    log =
      capture_log(fn ->
        assert :error = ModerationLog.log("hello", api: TestDiscordApi)
      end)

    assert log =~ "Failed to post moderation log to channel #{@log_channel_id}"
  end
end
