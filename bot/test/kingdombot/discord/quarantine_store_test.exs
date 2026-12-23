defmodule Kingdombot.Discord.QuarantineStoreTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.QuarantineStore
  alias Kingdombot.FakeDatabase

  @guild_id 100
  @other_guild_id 200
  @user_id 400
  @other_user_id 401
  @role_id 300
  @quarantine_role 900
  @now ~U[2026-12-23 12:00:00Z]

  defp start_store(opts \\ []) do
    name = :"quarantine_store_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({QuarantineStore, Keyword.put(opts, :name, name)}, id: name)
    start_supervised!(spec)
    name
  end

  defp record(overrides \\ %{}) do
    Map.merge(
      %{
        guild_id: @guild_id,
        user_id: @user_id,
        previous_roles: [@role_id],
        quarantine_role_id: @quarantine_role,
        reason: "spam",
        quarantined_at: @now
      },
      overrides
    )
  end

  test "stores, reads, lists, and deletes quarantines in memory" do
    store = start_store()

    expected = record()
    assert :ok = QuarantineStore.put(expected, store)
    assert QuarantineStore.get(@guild_id, @user_id, store) == expected
    assert QuarantineStore.get(@guild_id, @other_user_id, store) == nil

    assert :ok =
             QuarantineStore.put(
               record(%{user_id: @other_user_id, previous_roles: [@role_id, 301]}),
               store
             )

    assert QuarantineStore.list(@guild_id, store) == [
             record(),
             record(%{user_id: @other_user_id, previous_roles: [@role_id, 301]})
           ]

    assert length(QuarantineStore.all(store)) == 2
    assert QuarantineStore.count(store) == 2

    assert :ok = QuarantineStore.delete(@guild_id, @user_id, store)
    assert QuarantineStore.get(@guild_id, @user_id, store) == nil
    assert QuarantineStore.count(store) == 1
  end

  test "persists quarantines to a JSON file and reloads them" do
    file =
      Path.join(
        System.tmp_dir!(),
        "kingdombot_quarantine_#{System.unique_integer([:positive])}.json"
      )

    on_exit(fn -> File.rm(file) end)

    store = start_store(file: file)
    assert :ok = QuarantineStore.put(record(), store)

    reloaded = start_store(file: file)
    assert QuarantineStore.get(@guild_id, @user_id, reloaded) == record()
  end

  test "shares quarantines through the postgres store across instances" do
    table = FakeDatabase.new_table()
    opts = [store: :postgres, db: FakeDatabase, db_server: table]
    store = start_store(opts)
    other_machine = start_store(opts)

    assert :ok = QuarantineStore.put(record(), store)
    assert QuarantineStore.get(@guild_id, @user_id, other_machine) == record()

    assert :ok =
             QuarantineStore.put(
               record(%{guild_id: @other_guild_id, user_id: @other_user_id}),
               other_machine
             )

    assert QuarantineStore.list(@guild_id, store) == [record()]
    assert length(QuarantineStore.all(store)) == 2
    assert QuarantineStore.count(store) == 2

    assert :ok = QuarantineStore.delete(@guild_id, @user_id, other_machine)
    assert QuarantineStore.count(store) == 1
  end

  test "accepts string IDs and normalizes roles" do
    store = start_store()

    :ok =
      QuarantineStore.put(
        %{
          "guild_id" => "100",
          "user_id" => "400",
          "previous_roles" => ["301", 300, "301"],
          "quarantine_role_id" => "900",
          "reason" => "test",
          "quarantined_at" => "2026-12-23T12:00:00Z"
        },
        store
      )

    assert %{
             guild_id: 100,
             user_id: 400,
             previous_roles: [300, 301],
             quarantine_role_id: 900,
             reason: "test",
             quarantined_at: ~U[2026-12-23 12:00:00Z]
           } = QuarantineStore.get(100, 400, store)
  end
end
