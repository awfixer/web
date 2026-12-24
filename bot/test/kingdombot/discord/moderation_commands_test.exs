defmodule Kingdombot.Discord.ModerationCommandsTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.{Commands, Interactions, ModerationLog, QuarantineStore}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.AutoModerationRule
  alias Nostrum.Struct.Guild.{Member, Role}
  alias Nostrum.Struct.Message

  @guild_id 100
  @moderator_id 400
  @target_id 222
  @moderation_permission "1099511627776"
  @manage_guild_permission "32"

  setup do
    TestDiscordApi.reset()

    store = :"quarantine_store_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({QuarantineStore, name: store, file: nil}, id: store)
    start_supervised!(spec)

    %{store: store, opts: [api: TestDiscordApi, store: store, log: false]}
  end

  defp payload(name, options, permissions \\ @moderation_permission) do
    %{
      "type" => 2,
      "data" => %{"name" => name, "options" => options},
      "guild_id" => to_string(@guild_id),
      "member" => %{
        "user" => %{"id" => to_string(@moderator_id), "username" => "mod"},
        "permissions" => permissions
      }
    }
  end

  defp ephemeral_content(response) do
    assert %{type: 4, data: %{flags: 64, content: content}} = response
    content
  end

  test "registers guild-only moderation commands with member permissions" do
    definitions = Commands.definitions()

    quarantine = Enum.find(definitions, &(&1.name == "quarantine"))
    assert quarantine.default_member_permissions == @moderation_permission
    assert quarantine.integration_types == [0]
    assert quarantine.contexts == [0]
    assert Enum.any?(quarantine.options, &(&1.name == "user" and &1.type == 6))

    automod = Enum.find(definitions, &(&1.name == "automod"))
    assert automod.default_member_permissions == @manage_guild_permission
    assert Enum.any?(automod.options, &(&1.name == "action"))
  end

  test "denies moderation commands without the required permission" do
    for name <- ["quarantine", "unquarantine", "timeout"] do
      content = payload(name, [], "0") |> Interactions.handle() |> ephemeral_content()
      assert content =~ "[denied]"
    end

    content =
      payload("automod", [%{"name" => "action", "value" => "list"}], "0")
      |> Interactions.handle()
      |> ephemeral_content()

    assert content =~ "[denied]"
  end

  test "lists auto-moderation rules with /automod", %{opts: opts} do
    TestDiscordApi.configure(
      get_auto_moderation_rules:
        {:ok,
         [
           %AutoModerationRule{
             id: 42,
             name: "Spam",
             enabled: true,
             trigger_type: 3,
             actions: [%AutoModerationRule.Action{type: 1}]
           }
         ]}
    )

    content =
      payload("automod", [%{"name" => "action", "value" => "list"}], @manage_guild_permission)
      |> Interactions.handle(opts)
      |> ephemeral_content()

    assert content =~ "Spam"
    assert content =~ "42"
    assert content =~ "enabled"
    assert content =~ "actions 1"
  end

  test "quarantines and releases a member through slash commands", %{opts: opts} do
    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @target_id, roles: [@guild_id, 301]}},
      get_roles:
        {:ok,
         [
           %Role{id: @guild_id, name: "@everyone", managed: false},
           %Role{id: 900, name: "Quarantined", managed: false}
         ]},
      modify_member: {:ok, %Member{user_id: @target_id, roles: [900]}},
      get_guild_channels: {:ok, []},
      timeout_member: {:ok, %Member{user_id: @target_id}},
      remove_timeout: {:ok, %Member{}}
    )

    content =
      payload("quarantine", [
        %{"name" => "user", "value" => to_string(@target_id)},
        %{"name" => "duration_minutes", "value" => 60},
        %{"name" => "reason", "value" => "spam"}
      ])
      |> Interactions.handle(opts)
      |> ephemeral_content()

    assert content =~ "[quarantine]"
    assert content =~ "Quarantined <@#{@target_id}>"
    assert content =~ "timed out for 60 minute(s)"

    content =
      payload("unquarantine", [
        %{"name" => "user", "value" => to_string(@target_id)}
      ])
      |> Interactions.handle(opts)
      |> ephemeral_content()

    assert content =~ "[unquarantine]"
    assert content =~ "Released"
  end

  test "posts quarantine, release, and timeout logs with the moderator", %{store: store} do
    opts = [api: TestDiscordApi, store: store]

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @target_id, roles: [@guild_id, 301]}},
      get_roles:
        {:ok,
         [
           %Role{id: @guild_id, name: "@everyone", managed: false},
           %Role{id: 900, name: "Quarantined", managed: false}
         ]},
      modify_member: {:ok, %Member{user_id: @target_id, roles: [900]}},
      get_guild_channels: {:ok, []},
      create_message: {:ok, %Message{id: 1}},
      remove_timeout: {:ok, %Member{}},
      timeout_member: {:ok, %Member{user_id: @target_id}}
    )

    payload("quarantine", [
      %{"name" => "user", "value" => to_string(@target_id)},
      %{"name" => "reason", "value" => "spam"}
    ])
    |> Interactions.handle(opts)

    payload("unquarantine", [
      %{"name" => "user", "value" => to_string(@target_id)},
      %{"name" => "reason", "value" => "appeal"}
    ])
    |> Interactions.handle(opts)

    payload("timeout", [
      %{"name" => "user", "value" => to_string(@target_id)},
      %{"name" => "duration_minutes", "value" => 5}
    ])
    |> Interactions.handle(opts)

    contents =
      TestDiscordApi.calls()
      |> Enum.filter(&match?({:create_message, [_, _]}, &1))
      |> Enum.map(fn {:create_message, [channel_id, payload]} ->
        assert channel_id == ModerationLog.channel_id()
        get_in(payload, [:components, Access.at(0), :components, Access.at(0), :content])
      end)

    assert [quarantined, released, timed_out] = contents
    assert quarantined =~ "Moderator:** <@#{@moderator_id}>"
    assert released =~ "Quarantine released"
    assert timed_out =~ "Member timed out"
    assert timed_out =~ "Duration:** 300s"
  end

  test "times out a member with /timeout", %{opts: opts} do
    TestDiscordApi.configure(timeout_member: {:ok, %Member{user_id: @target_id}})

    content =
      payload("timeout", [
        %{"name" => "user", "value" => to_string(@target_id)},
        %{"name" => "duration_minutes", "value" => 15}
      ])
      |> Interactions.handle(opts)
      |> ephemeral_content()

    assert content =~ "[timeout]"
    assert content =~ "Timed out <@#{@target_id}>"
    assert [{:timeout_member, [@guild_id, @target_id, 900, _reason]}] = TestDiscordApi.calls()
  end
end
