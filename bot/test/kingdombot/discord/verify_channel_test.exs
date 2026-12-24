defmodule Kingdombot.Discord.VerifyChannelTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.{ServerLayout, VerifyChannel}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Embed
  alias Nostrum.Struct.Message
  alias Nostrum.Struct.User

  @category_id 1_585_458_999_648_591_983
  @channel_id 1_585_459_001_145_950_298
  @verified_role_id 1_543_709_648_232_775_710
  @bot_id 999
  @member_id 400

  setup do
    TestDiscordApi.reset()
    :ok
  end

  defp message(author_id, embeds) do
    %Message{
      id: 1,
      channel_id: @channel_id,
      author: %User{id: author_id, bot: author_id == @bot_id},
      embeds: embeds
    }
  end

  test "hard-codes the Verify category, channel, Verified role, and tier rules" do
    assert ServerLayout.verify_category_id() == @category_id
    assert ServerLayout.verify_channel_id() == @channel_id
    assert ServerLayout.verified_role_id() == @verified_role_id

    assert VerifyChannel.category_id() == @category_id
    assert VerifyChannel.channel_id() == @channel_id

    assert ServerLayout.verified_rule() == %{
             role_id: @verified_role_id,
             role_name: "Verified",
             metadata_key: "verified",
             comparator: :boolean_equal,
             value: "true"
           }

    assert Enum.map(
             ServerLayout.tier_rules(),
             &{&1.role_name, &1.metadata_key, &1.comparator, &1.value}
           ) == [
             {"Base", "tier", :integer_equal, "1"},
             {"Pro", "tier", :integer_equal, "2"},
             {"Max", "tier", :integer_equal, "3"}
           ]
  end

  test "builds the verification embed payload" do
    payload = VerifyChannel.message_payload()

    assert payload.allowed_mentions == :none
    assert [embed] = payload.embeds
    assert embed.title == "Verify"
    assert embed.url =~ "https://verify.acw.rest/"
    assert embed.description =~ "Server access is limited to paying"
    assert embed.description =~ "https://dash.acw.rest/connections"
    assert embed.description =~ "https://dash.acw.rest/subscriptions"
    assert embed.footer == %{text: "acw.rest / verify"}
  end

  test "posts the embed when the Verify channel has no bot embed" do
    TestDiscordApi.configure(
      get_channel_messages: {:ok, [message(@member_id, [])]},
      create_message: {:ok, %Message{id: 2}}
    )

    assert {:ok, :sent} = VerifyChannel.ensure_embed(api: TestDiscordApi, bot_user_id: @bot_id)

    assert [
             {:get_channel_messages, [@channel_id, 50]},
             {:create_message, [@channel_id, payload]}
           ] = TestDiscordApi.calls()

    assert payload == VerifyChannel.message_payload()
  end

  test "skips posting when the bot embed already exists" do
    embed = VerifyChannel.embed()
    existing = message(@bot_id, [%Embed{title: embed.title, description: embed.description}])
    TestDiscordApi.configure(get_channel_messages: {:ok, [existing]})

    assert {:ok, :exists} = VerifyChannel.ensure_embed(api: TestDiscordApi, bot_user_id: @bot_id)
    assert [{:get_channel_messages, [@channel_id, 50]}] = TestDiscordApi.calls()
  end

  test "recognizes an existing bot embed with markdown emphasis inside the marker" do
    existing =
      message(@bot_id, [
        %Embed{
          title: "Verify",
          description: "**Server access is limited to paying **acw.rest** subscribers.**"
        }
      ])

    TestDiscordApi.configure(get_channel_messages: {:ok, [existing]})

    assert {:ok, :exists} = VerifyChannel.ensure_embed(api: TestDiscordApi, bot_user_id: @bot_id)
    assert [{:get_channel_messages, [@channel_id, 50]}] = TestDiscordApi.calls()
  end

  test "ignores another author's matching embed and re-posts the bot embed" do
    embed = VerifyChannel.embed()
    other = message(@member_id, [%Embed{title: embed.title, description: embed.description}])

    TestDiscordApi.configure(
      get_channel_messages: {:ok, [other]},
      create_message: {:ok, %Message{id: 3}}
    )

    assert {:ok, :sent} = VerifyChannel.ensure_embed(api: TestDiscordApi, bot_user_id: @bot_id)
  end
end
