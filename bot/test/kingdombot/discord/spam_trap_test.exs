defmodule Kingdombot.Discord.SpamTrapTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Kingdombot.Discord.SpamTrap
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Message
  alias Nostrum.Struct.Message.Component
  alias Nostrum.Struct.User

  @channel_id 1_585_197_925_989_097_623
  @log_channel_id 1_536_934_922_831_401_125
  @guild_id 100
  @bot_id 999
  @user_id 400
  @other_channel_id 555

  setup do
    TestDiscordApi.reset()
    :ok
  end

  defp message(attrs \\ %{}) do
    defaults = %{
      id: 1,
      content: "spam",
      channel_id: @channel_id,
      guild_id: @guild_id,
      author: %User{id: @user_id, username: "member", bot: false},
      webhook_id: nil,
      components: []
    }

    struct(Message, Map.merge(defaults, Map.new(attrs)))
  end

  test "hard-codes the trap channel" do
    assert SpamTrap.channel_id() == @channel_id
    assert to_string(SpamTrap.channel_id()) == "1585197925989097623"
    assert SpamTrap.trap_channel?(@channel_id)
    refute SpamTrap.trap_channel?(@other_channel_id)
    refute SpamTrap.trap_channel?(nil)
  end

  test "hard-codes the moderator-only ban log channel" do
    assert SpamTrap.log_channel_id() == @log_channel_id
    assert to_string(SpamTrap.log_channel_id()) == "1536934922831401125"
  end

  test "notice payload is a Components V2 container with the warning text" do
    payload = SpamTrap.notice_payload()

    assert payload.flags == 32_768
    refute Map.has_key?(payload, :content)
    refute Map.has_key?(payload, :embeds)
    assert [%{type: 17, components: [%{type: 10, content: content}]}] = payload.components
    assert content =~ "trap for spammers"
    assert content =~ "banned"
    assert content =~ "no way to appeal"
  end

  test "ban log payload is a Components V2 container with ban details" do
    banned_at = ~U[2026-12-23 21:50:00Z]
    payload = SpamTrap.ban_log_payload(@user_id, 777, banned_at)

    assert payload.flags == 32_768
    refute Map.has_key?(payload, :content)
    refute Map.has_key?(payload, :embeds)
    assert [%{type: 17, components: [%{type: 10, content: content}]}] = payload.components
    assert content =~ "Spam trap ban"
    assert content =~ "<@#{@user_id}>"
    assert content =~ "`#{@user_id}`"
    assert content =~ "<##{@channel_id}>"
    assert content =~ "`777`"
    assert content =~ "<t:#{DateTime.to_unix(banned_at, :second)}:f>"
  end

  describe "ensure_notice/1" do
    test "posts the notice when the channel has no bot notice" do
      TestDiscordApi.configure(
        get_channel_messages: {:ok, [message(%{author: %User{id: @user_id, bot: false}})]},
        create_message: {:ok, %Message{id: 2}}
      )

      assert {:ok, :sent} = SpamTrap.ensure_notice(api: TestDiscordApi, bot_user_id: @bot_id)

      assert [
               {:get_channel_messages, [@channel_id, 100]},
               {:create_message, [@channel_id, payload]}
             ] = TestDiscordApi.calls()

      assert payload == SpamTrap.notice_payload()
    end

    test "skips posting when the bot notice already exists" do
      existing_notice = %Message{
        id: 2,
        channel_id: @channel_id,
        author: %User{id: @bot_id, bot: true},
        components: [%Component{type: 17, components: [%Component{type: 10}]}]
      }

      TestDiscordApi.configure(get_channel_messages: {:ok, [existing_notice]})

      assert {:ok, :exists} = SpamTrap.ensure_notice(api: TestDiscordApi, bot_user_id: @bot_id)
      assert [{:get_channel_messages, [@channel_id, 100]}] = TestDiscordApi.calls()
    end

    test "does not treat another bot's or plain message as its notice" do
      others = [
        %Message{
          id: 2,
          author: %User{id: 111, bot: true},
          components: [%Component{type: 17}]
        },
        message(%{author: %User{id: @bot_id, bot: true}, components: []})
      ]

      TestDiscordApi.configure(
        get_channel_messages: {:ok, others},
        create_message: {:ok, %Message{id: 3}}
      )

      assert {:ok, :sent} = SpamTrap.ensure_notice(api: TestDiscordApi, bot_user_id: @bot_id)

      assert [
               {:get_channel_messages, [@channel_id, 100]},
               {:create_message, [@channel_id, _payload]}
             ] = TestDiscordApi.calls()
    end

    test "does not post when history cannot be checked" do
      TestDiscordApi.configure(
        get_channel_messages: {:error, %Nostrum.Error.ApiError{status_code: 403}}
      )

      log =
        capture_log(fn ->
          assert {:error, _reason} =
                   SpamTrap.ensure_notice(api: TestDiscordApi, bot_user_id: @bot_id)
        end)

      assert log =~ "Could not check spam trap channel history"
      assert [{:get_channel_messages, [@channel_id, 100]}] = TestDiscordApi.calls()
    end

    test "requires a bot user id" do
      log =
        capture_log(fn ->
          assert {:error, :missing_bot_user_id} = SpamTrap.ensure_notice(api: TestDiscordApi)
        end)

      assert log =~ "bot user ID is unavailable"
      assert TestDiscordApi.calls() == []
    end
  end

  describe "handle_message/2" do
    test "bans the author of a message in the trap channel and logs the ban" do
      banned_at = ~U[2026-12-23 21:50:00Z]

      TestDiscordApi.configure(
        ban_member: :ok,
        create_message: {:ok, %Message{id: 2}}
      )

      assert {:banned, @user_id} =
               SpamTrap.handle_message(message(), api: TestDiscordApi, now: banned_at)

      assert [
               {:ban_member, [@guild_id, @user_id, reason]},
               {:create_message, [@log_channel_id, payload]}
             ] = TestDiscordApi.calls()

      assert reason =~ "spam trap"
      assert payload == SpamTrap.ban_log_payload(@user_id, 1, banned_at)
    end

    test "still bans when posting the ban log fails" do
      TestDiscordApi.configure(
        ban_member: :ok,
        create_message:
          {:error,
           %Nostrum.Error.ApiError{status_code: 403, response: %{message: "Missing Access"}}}
      )

      log =
        capture_log(fn ->
          assert {:banned, @user_id} =
                   SpamTrap.handle_message(message(), api: TestDiscordApi)
        end)

      assert log =~ "Failed to post spam trap ban log for user #{@user_id}"

      assert [
               {:ban_member, [@guild_id, @user_id, _reason]},
               {:create_message, [@log_channel_id, _]}
             ] =
               TestDiscordApi.calls()
    end

    test "ignores messages in other channels" do
      assert :ignore =
               SpamTrap.handle_message(message(%{channel_id: @other_channel_id}),
                 api: TestDiscordApi
               )

      assert TestDiscordApi.calls() == []
    end

    test "ignores bots, webhooks, and missing authors" do
      bot_message = message(%{author: %User{id: 1, username: "bot", bot: true}})
      webhook_message = message(%{webhook_id: 123})
      no_author = message(%{author: nil})

      assert :ignore = SpamTrap.handle_message(bot_message, api: TestDiscordApi)
      assert :ignore = SpamTrap.handle_message(webhook_message, api: TestDiscordApi)
      assert :ignore = SpamTrap.handle_message(no_author, api: TestDiscordApi)
      assert TestDiscordApi.calls() == []
    end

    test "reports a failed ban" do
      TestDiscordApi.configure(
        ban_member:
          {:error,
           %Nostrum.Error.ApiError{status_code: 403, response: %{message: "Missing Permissions"}}}
      )

      log =
        capture_log(fn ->
          assert {:error, %Nostrum.Error.ApiError{status_code: 403}} =
                   SpamTrap.handle_message(message(), api: TestDiscordApi)
        end)

      assert log =~ "Failed to ban user #{@user_id}"
      assert [{:ban_member, [@guild_id, @user_id, _reason]}] = TestDiscordApi.calls()
    end

    test "does not log a ban when the ban fails" do
      TestDiscordApi.configure(ban_member: {:error, :boom})

      capture_log(fn ->
        assert {:error, :boom} = SpamTrap.handle_message(message(), api: TestDiscordApi)
      end)

      assert [{:ban_member, [@guild_id, @user_id, _reason]}] = TestDiscordApi.calls()
    end
  end
end
