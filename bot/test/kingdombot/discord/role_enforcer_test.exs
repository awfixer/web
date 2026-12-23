defmodule Kingdombot.Discord.RoleEnforcerTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Kingdombot.Discord.{QuarantineStore, RoleEnforcer, RoleKeeper}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Guild.Member
  alias Nostrum.Struct.Guild.Role

  @guild_id 100
  @role_id 300
  @deleted_role_id 302
  @user_id 400

  setup do
    TestDiscordApi.reset()

    keeper = :"role_keeper_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({RoleKeeper, name: keeper, file: nil}, id: keeper)
    start_supervised!(spec)

    %{keeper: keeper}
  end

  test "re-adds a sticky role missing from the member", %{keeper: keeper} do
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

    TestDiscordApi.configure(add_member_role: :ok)

    assert :ok =
             RoleEnforcer.enforce_member(@guild_id, @user_id, [],
               api: TestDiscordApi,
               keeper: keeper
             )

    assert [{:add_member_role, [@guild_id, @user_id, @role_id, _reason]}] =
             TestDiscordApi.calls()
  end

  test "does nothing when the member already has the sticky role", %{keeper: keeper} do
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    TestDiscordApi.configure(add_member_role: :ok)

    assert :ok =
             RoleEnforcer.enforce_member(@guild_id, @user_id, [@role_id],
               api: TestDiscordApi,
               keeper: keeper
             )

    assert TestDiscordApi.calls() == []
  end

  test "removes the assignment when Discord reports the role no longer exists", %{
    keeper: keeper
  } do
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

    TestDiscordApi.configure(
      add_member_role:
        {:error,
         %Nostrum.Error.ApiError{
           status_code: 404,
           response: %{code: 10_011, message: "Unknown Role"}
         }}
    )

    log =
      capture_log(fn ->
        assert :ok =
                 RoleEnforcer.enforce_member(@guild_id, @user_id, [],
                   api: TestDiscordApi,
                   keeper: keeper
                 )
      end)

    assert log =~ "no longer exists"
    assert RoleKeeper.count(keeper) == 0
  end

  test "does not restore sticky roles for quarantined members", %{keeper: keeper} do
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

    store = :"quarantine_store_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({QuarantineStore, name: store, file: nil}, id: store)
    start_supervised!(spec)

    :ok =
      QuarantineStore.put(
        %{
          guild_id: @guild_id,
          user_id: @user_id,
          previous_roles: [@role_id],
          quarantine_role_id: 999,
          reason: "test",
          quarantined_at: DateTime.utc_now()
        },
        store
      )

    TestDiscordApi.configure(add_member_role: :ok)

    assert :ok =
             RoleEnforcer.enforce_member(@guild_id, @user_id, [999],
               api: TestDiscordApi,
               keeper: keeper,
               quarantine_store: store
             )

    assert TestDiscordApi.calls() == []
  end

  test "reconcile removes deleted-role assignments and restores missing roles", %{keeper: keeper} do
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    :ok = RoleKeeper.assign(@guild_id, @deleted_role_id, @user_id, keeper)

    TestDiscordApi.configure(
      get_roles:
        {:ok,
         [
           %Role{id: @role_id, name: "Knight", position: 1, permissions: 0, color: 0},
           %Role{id: @guild_id, name: "@everyone", position: 0, permissions: 0, color: 0}
         ]},
      get_member: {:ok, %Member{user_id: @user_id, roles: []}},
      add_member_role: :ok
    )

    assert :ok = RoleEnforcer.reconcile(@guild_id, api: TestDiscordApi, keeper: keeper)

    assert RoleKeeper.assignments(keeper) == [
             %{guild_id: @guild_id, role_id: @role_id, user_id: @user_id}
           ]

    assert [
             {:get_roles, [@guild_id]},
             {:get_member, [@guild_id, @user_id]},
             {:add_member_role, [@guild_id, @user_id, @role_id, _reason]}
           ] = TestDiscordApi.calls()
  end
end
