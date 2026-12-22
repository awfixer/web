defmodule Kingdombot.Discord.AutoResponderTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.AutoResponder

  @guild_id 100
  @channel_id 200

  defp message(attrs \\ %{}) do
    defaults = %{
      id: 1,
      content: "hello",
      channel_id: @channel_id,
      guild_id: @guild_id,
      author: %Nostrum.Struct.User{id: 42, username: "member", bot: false},
      webhook_id: nil
    }

    struct(Nostrum.Struct.Message, Map.merge(defaults, Map.new(attrs)))
  end

  defp opts(overrides \\ []) do
    Keyword.merge([guild_id: @guild_id, channel_ids: nil], overrides)
  end

  test "replies in the same channel with a configured response" do
    assert {:reply, @channel_id, response} = AutoResponder.handle_message(message(), opts())

    assert response in [
             "Hello there!",
             "Hey! Welcome to the kingdom.",
             "Hi! How can I help?"
           ]
  end

  test "matches phrases case-insensitively" do
    msg = message(%{content: "GOOD MORNING everyone"})

    assert {:reply, @channel_id, response} = AutoResponder.handle_message(msg, opts())
    assert response in ["Good morning!", "Morning, kingdom!"]
  end

  test "ignores messages with no matching phrase" do
    assert :ignore = AutoResponder.handle_message(message(%{content: "nothing here"}), opts())
    assert :ignore = AutoResponder.handle_message(message(%{content: "this"}), opts())
  end

  test "ignores bot authors and webhooks" do
    bot_message = message(%{author: %Nostrum.Struct.User{id: 1, username: "bot", bot: true}})
    webhook_message = message(%{webhook_id: 999})

    assert :ignore = AutoResponder.handle_message(bot_message, opts())
    assert :ignore = AutoResponder.handle_message(webhook_message, opts())
  end

  test "ignores direct messages and messages from other guilds" do
    dm = message(%{guild_id: nil})
    other_guild = message(%{guild_id: 999})

    assert :ignore = AutoResponder.handle_message(dm, opts())
    assert :ignore = AutoResponder.handle_message(other_guild, opts())
  end

  test "ignores messages with empty content" do
    assert :ignore = AutoResponder.handle_message(message(%{content: ""}), opts())
  end

  test "responds in any channel when no channel filter is configured" do
    msg = message(%{channel_id: 555})

    assert {:reply, 555, _response} = AutoResponder.handle_message(msg, opts())
  end

  test "limits responses to configured channel IDs when set" do
    allowed =
      AutoResponder.handle_message(message(%{channel_id: 300}), opts(channel_ids: "300,301"))

    blocked =
      AutoResponder.handle_message(message(%{channel_id: 999}), opts(channel_ids: "300,301"))

    assert {:reply, 300, _response} = allowed
    assert :ignore = blocked
  end

  test "accepts integer and list guild/channel filters" do
    assert {:reply, @channel_id, _} =
             AutoResponder.handle_message(
               message(),
               opts(guild_id: @guild_id, channel_ids: [@channel_id])
             )

    assert :ignore =
             AutoResponder.handle_message(message(%{guild_id: 999}), opts(guild_id: @guild_id))
  end
end
