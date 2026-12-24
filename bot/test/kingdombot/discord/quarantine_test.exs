defmodule Kingdombot.Discord.QuarantineTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.{ModerationLog, Quarantine, QuarantineStore}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Guild.{Member, Role}
  alias Nostrum.Struct.Message

  @guild_id 100
  @user_id 400
  @quarantine_role_id 900
  @member_role_id 301
  @channel_text 10
  @channel_voice 20

  setup do
    TestDiscordApi.reset()

    store = :"quarantine_store_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({QuarantineStore, name: store, file: nil}, id: store)
    start_supervised!(spec)

    %{store: store, opts: [api: TestDiscordApi, store: store, log: false]}
  end

  defp role(id, name) do
    %Role{id: id, name: name, position: 1, permissions: 0, color: 0, managed: false}
  end

  defp configure_quarantine(member_roles) do
    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: member_roles}},
      get_roles:
        {:ok,
         [
           role(@guild_id, "@everyone"),
           role(@member_role_id, "Member"),
           role(@quarantine_role_id, "Quarantined")
         ]},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id]}},
      get_guild_channels:
        {:ok,
         [
           %Nostrum.Struct.Channel{id: @channel_text, type: 0},
           %Nostrum.Struct.Channel{id: @channel_voice, type: 2}
         ]},
      edit_channel_permissions: :ok,
      timeout_member: {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id]}},
      remove_timeout: {:ok, %Member{user_id: @user_id, roles: [@member_role_id]}}
    )
  end

  test "quarantines a member: saves roles, applies role, locks channels, and times out",
       %{store: store, opts: opts} do
    configure_quarantine([@guild_id, @member_role_id])

    assert {:ok, record} =
             Quarantine.quarantine(
               @guild_id,
               @user_id,
               opts ++ [duration_seconds: 3600, reason: "raid spam"]
             )

    assert record.guild_id == @guild_id
    assert record.user_id == @user_id
    assert record.previous_roles == [@member_role_id]
    assert record.quarantine_role_id == @quarantine_role_id
    assert record.reason == "raid spam"

    assert QuarantineStore.get(@guild_id, @user_id, store) == record
    assert Quarantine.quarantined?(@guild_id, @user_id, opts)

    deny = Integer.to_string(Quarantine.deny_mask())

    assert TestDiscordApi.calls() == [
             {:get_member, [@guild_id, @user_id]},
             {:get_roles, [@guild_id]},
             {:modify_member,
              [
                @guild_id,
                @user_id,
                %{roles: [@quarantine_role_id]},
                "raid spam"
              ]},
             {:get_guild_channels, [@guild_id]},
             {:edit_channel_permissions,
              [
                @channel_text,
                @quarantine_role_id,
                %{type: 0, allow: "0", deny: deny},
                "raid spam"
              ]},
             {:edit_channel_permissions,
              [
                @channel_voice,
                @quarantine_role_id,
                %{type: 0, allow: "0", deny: deny},
                "raid spam"
              ]},
             {:timeout_member, [@guild_id, @user_id, 3600, "raid spam"]}
           ]
  end

  test "does not quarantine an already quarantined member", %{opts: opts} do
    configure_quarantine([@guild_id, @member_role_id])
    assert {:ok, _record} = Quarantine.quarantine(@guild_id, @user_id, opts)
    TestDiscordApi.reset()
    assert {:error, :already_quarantined} = Quarantine.quarantine(@guild_id, @user_id, opts)
    assert TestDiscordApi.calls() == []
  end

  test "creates the quarantine role with zero permissions when missing", %{opts: opts} do
    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: [@guild_id, @member_role_id]}},
      get_roles: {:ok, [role(@guild_id, "@everyone"), role(@member_role_id, "Member")]},
      create_role: {:ok, role(@quarantine_role_id, "Quarantined")},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id]}},
      get_guild_channels: {:ok, []},
      remove_timeout: {:ok, %Member{}}
    )

    assert {:ok, %{quarantine_role_id: @quarantine_role_id}} =
             Quarantine.quarantine(@guild_id, @user_id, opts)

    assert [
             {:get_member, [@guild_id, @user_id]},
             {:get_roles, [@guild_id]},
             {:create_role, [@guild_id, options, _reason]},
             {:modify_member, [@guild_id, @user_id, %{roles: [@quarantine_role_id]}, _reason2]},
             {:get_guild_channels, [@guild_id]}
           ] = TestDiscordApi.calls()

    assert options == %{
             name: "Quarantined",
             permissions: "0",
             colors: %{primary_color: 0, secondary_color: nil, tertiary_color: nil},
             hoist: true,
             mentionable: false
           }
  end

  test "releases a quarantine, restoring still-existing roles and clearing timeout", %{
    store: store,
    opts: opts
  } do
    configure_quarantine([@guild_id, @member_role_id])
    assert {:ok, record} = Quarantine.quarantine(@guild_id, @user_id, opts)
    TestDiscordApi.reset()

    TestDiscordApi.configure(
      get_roles:
        {:ok,
         [
           role(@guild_id, "@everyone"),
           role(@member_role_id, "Member"),
           role(@quarantine_role_id, "Quarantined")
         ]},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [@member_role_id]}},
      remove_timeout: {:ok, %Member{user_id: @user_id, roles: [@member_role_id]}}
    )

    assert {:ok, released} = Quarantine.release(@guild_id, @user_id, opts)
    assert released.previous_roles == [@member_role_id]
    assert released.quarantine_role_id == record.quarantine_role_id
    assert QuarantineStore.get(@guild_id, @user_id, store) == nil

    assert [
             {:get_roles, [@guild_id]},
             {:modify_member,
              [
                @guild_id,
                @user_id,
                %{roles: [@member_role_id]},
                "Quarantine released by Kingdombot"
              ]},
             {:remove_timeout, [@guild_id, @user_id, "Quarantine released by Kingdombot"]}
           ] = TestDiscordApi.calls()

    assert {:error, :not_quarantined} = Quarantine.release(@guild_id, @user_id, opts)
  end

  test "re-applies the quarantine role when a member update shows extra roles", %{
    store: store,
    opts: opts
  } do
    :ok =
      QuarantineStore.put(
        %{
          guild_id: @guild_id,
          user_id: @user_id,
          previous_roles: [@member_role_id],
          quarantine_role_id: @quarantine_role_id,
          reason: "test",
          quarantined_at: DateTime.utc_now()
        },
        store
      )

    TestDiscordApi.configure(modify_member: {:ok, %Member{}})

    assert :ok =
             Quarantine.enforce_member(
               @guild_id,
               @user_id,
               [@quarantine_role_id, @member_role_id],
               opts
             )

    assert [{:modify_member, [@guild_id, @user_id, %{roles: [@quarantine_role_id]}, _reason]}] =
             TestDiscordApi.calls()

    TestDiscordApi.reset()
    TestDiscordApi.configure(modify_member: {:ok, %Member{}})

    assert :ok =
             Quarantine.enforce_member(@guild_id, @user_id, [@quarantine_role_id], opts)

    assert TestDiscordApi.calls() == []
  end

  test "posts quarantine and release audit logs to the moderator-only channel", %{
    store: store
  } do
    opts = [api: TestDiscordApi, store: store, moderator_id: 777]

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: [@guild_id, @member_role_id]}},
      get_roles:
        {:ok,
         [
           role(@guild_id, "@everyone"),
           role(@member_role_id, "Member"),
           role(@quarantine_role_id, "Quarantined")
         ]},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id]}},
      get_guild_channels: {:ok, []},
      create_message: {:ok, %Message{id: 1}},
      remove_timeout: {:ok, %Member{}}
    )

    assert {:ok, _record} =
             Quarantine.quarantine(@guild_id, @user_id, opts ++ [reason: "spam"])

    assert {:ok, _record} = Quarantine.release(@guild_id, @user_id, opts ++ [reason: "appeal"])

    messages =
      TestDiscordApi.calls()
      |> Enum.filter(&match?({:create_message, [_, _]}, &1))
      |> Enum.map(fn {:create_message, [channel_id, payload]} ->
        assert channel_id == ModerationLog.channel_id()
        assert payload.flags == 32_768
        get_in(payload, [:components, Access.at(0), :components, Access.at(0), :content])
      end)

    assert [applied, released] = messages
    assert applied =~ "Quarantine applied"
    assert applied =~ "<@#{@user_id}>"
    assert applied =~ "Moderator:** <@777>"
    assert applied =~ "Reason:** spam"
    assert released =~ "Quarantine released"
    assert released =~ "Reason:** appeal"
  end

  test "uses the configured quarantine role and resets non-zero permissions", %{
    opts: opts
  } do
    non_zero = %{role(@quarantine_role_id, "Quarantined") | permissions: "8"}

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: [@guild_id, @member_role_id]}},
      get_roles:
        {:ok,
         [
           role(@guild_id, "@everyone"),
           role(@member_role_id, "Member"),
           non_zero
         ]},
      modify_role: {:ok, role(@quarantine_role_id, "Quarantined")},
      modify_member: {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id]}},
      get_guild_channels: {:ok, []}
    )

    opts = opts ++ [quarantine_role_id: @quarantine_role_id]

    assert {:ok, %{quarantine_role_id: @quarantine_role_id}} =
             Quarantine.quarantine(@guild_id, @user_id, opts)

    assert Enum.any?(TestDiscordApi.calls(), fn
             {:modify_role,
              [@guild_id, @quarantine_role_id, %{permissions: "0", mentionable: false}, _reason]} ->
               true

             _other ->
               false
           end)
  end

  test "locks a new channel and enforces the configured role across channels", %{
    opts: opts
  } do
    opts = opts ++ [quarantine_role_id: @quarantine_role_id]
    deny = Integer.to_string(Quarantine.deny_mask())

    TestDiscordApi.configure(
      get_roles: {:ok, [role(@guild_id, "@everyone"), role(@quarantine_role_id, "Quarantined")]},
      get_guild_channels: {:ok, [%Nostrum.Struct.Channel{id: @channel_text, type: 0}]},
      edit_channel_permissions: :ok
    )

    assert :ok = Quarantine.lock_channel(@guild_id, 555, opts)

    assert [
             {:edit_channel_permissions,
              [555, @quarantine_role_id, %{type: 0, allow: "0", deny: ^deny}, _reason]}
           ] =
             TestDiscordApi.calls()

    TestDiscordApi.reset()

    TestDiscordApi.configure(
      get_roles: {:ok, [role(@guild_id, "@everyone"), role(@quarantine_role_id, "Quarantined")]},
      get_guild_channels: {:ok, [%Nostrum.Struct.Channel{id: @channel_text, type: 0}]},
      edit_channel_permissions: :ok
    )

    assert :ok = Quarantine.ensure_enforced(@guild_id, opts)

    assert [
             {:get_roles, [@guild_id]},
             {:get_guild_channels, [@guild_id]},
             {:edit_channel_permissions,
              [@channel_text, @quarantine_role_id, %{type: 0, allow: "0", deny: ^deny}, _reason]}
           ] = TestDiscordApi.calls()
  end

  test "reconcile enforces active quarantines", %{store: store, opts: opts} do
    :ok =
      QuarantineStore.put(
        %{
          guild_id: @guild_id,
          user_id: @user_id,
          previous_roles: [@member_role_id],
          quarantine_role_id: @quarantine_role_id,
          reason: "test",
          quarantined_at: DateTime.utc_now()
        },
        store
      )

    TestDiscordApi.configure(
      get_member:
        {:ok, %Member{user_id: @user_id, roles: [@quarantine_role_id, @member_role_id]}},
      modify_member: {:ok, %Member{}}
    )

    assert :ok = Quarantine.reconcile(@guild_id, opts)

    assert [
             {:get_member, [@guild_id, @user_id]},
             {:modify_member, [@guild_id, @user_id, %{roles: [@quarantine_role_id]}, _reason]}
           ] =
             TestDiscordApi.calls()
  end
end
