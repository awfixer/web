defmodule Kingdombot.Discord.RoleKeeperTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.RoleKeeper
  alias Kingdombot.FakeDatabase

  @guild_id 100
  @other_guild_id 200
  @role_id 300
  @other_role_id 301
  @user_id 400
  @other_user_id 401

  defp start_keeper(opts \\ []) do
    name = :"role_keeper_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({RoleKeeper, Keyword.put(opts, :name, name)}, id: name)
    start_supervised!(spec)
    name
  end

  test "assigns, lists, and counts sticky roles" do
    keeper = start_keeper()

    assert :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    assert :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

    assert RoleKeeper.count(keeper) == 1

    assert RoleKeeper.assignments(keeper) == [
             %{guild_id: @guild_id, role_id: @role_id, user_id: @user_id}
           ]
  end

  test "missing_roles only returns sticky roles absent from the member's roles" do
    keeper = start_keeper()
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    :ok = RoleKeeper.assign(@guild_id, @other_role_id, @user_id, keeper)
    :ok = RoleKeeper.assign(@guild_id, @role_id, @other_user_id, keeper)
    :ok = RoleKeeper.assign(@other_guild_id, @other_role_id, @user_id, keeper)

    assert RoleKeeper.missing_roles(@guild_id, @user_id, [], keeper) == [@role_id, @other_role_id]
    assert RoleKeeper.missing_roles(@guild_id, @user_id, [@role_id], keeper) == [@other_role_id]

    assert RoleKeeper.missing_roles(@guild_id, @user_id, [@role_id, @other_role_id], keeper) ==
             []

    assert RoleKeeper.missing_roles(@other_guild_id, @user_id, [], keeper) == [@other_role_id]
  end

  test "unassign removes one assignment and remove_role removes all for a role" do
    keeper = start_keeper()
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    :ok = RoleKeeper.assign(@guild_id, @role_id, @other_user_id, keeper)
    :ok = RoleKeeper.assign(@guild_id, @other_role_id, @user_id, keeper)

    assert :ok = RoleKeeper.unassign(@guild_id, @role_id, @user_id, keeper)
    assert RoleKeeper.count(keeper) == 2

    assert :ok = RoleKeeper.remove_role(@guild_id, @role_id, keeper)
    assert RoleKeeper.count(keeper) == 1

    assert RoleKeeper.assignments(keeper) == [
             %{guild_id: @guild_id, role_id: @other_role_id, user_id: @user_id}
           ]
  end

  test "persists assignments to a JSON file and reloads them" do
    file =
      Path.join(
        System.tmp_dir!(),
        "kingdombot_sticky_roles_#{System.unique_integer([:positive])}.json"
      )

    on_exit(fn -> File.rm(file) end)

    keeper = start_keeper(file: file)
    :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

    reloaded = start_keeper(file: file)

    assert RoleKeeper.assignments(reloaded) == [
             %{guild_id: @guild_id, role_id: @role_id, user_id: @user_id}
           ]

    :ok = RoleKeeper.unassign(@guild_id, @role_id, @user_id, keeper)
    assert RoleKeeper.assignments(start_keeper(file: file)) == []
  end

  test "shares assignments through the postgres store across instances" do
    table = FakeDatabase.new_table()

    opts = [store: :postgres, db: FakeDatabase, db_server: table]
    keeper = start_keeper(opts)
    other_machine = start_keeper(opts)

    assert :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    assert :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)
    assert :ok = RoleKeeper.assign(@guild_id, @role_id, @other_user_id, other_machine)

    assert RoleKeeper.count(keeper) == 2
    assert RoleKeeper.missing_roles(@guild_id, @user_id, [], other_machine) == [@role_id]
    assert RoleKeeper.missing_roles(@guild_id, @user_id, [@role_id], other_machine) == []

    assert RoleKeeper.assignments(keeper) == [
             %{guild_id: @guild_id, role_id: @role_id, user_id: @user_id},
             %{guild_id: @guild_id, role_id: @role_id, user_id: @other_user_id}
           ]

    assert :ok = RoleKeeper.unassign(@guild_id, @role_id, @user_id, other_machine)
    assert RoleKeeper.count(keeper) == 1
    assert :ok = RoleKeeper.remove_role(@guild_id, @role_id, keeper)
    assert RoleKeeper.count(other_machine) == 0
  end

  test "accepts string IDs" do
    keeper = start_keeper()
    :ok = RoleKeeper.assign("100", "300", "400", keeper)

    assert RoleKeeper.assignments(keeper) == [
             %{guild_id: 100, role_id: 300, user_id: 400}
           ]
  end
end
