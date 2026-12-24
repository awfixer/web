defmodule Kingdombot.LogStoreTest do
  use ExUnit.Case, async: true

  alias Kingdombot.LogStore

  test "buffers logger records and flushes them with app_logs fields" do
    parent = self()

    query_fun = fn sql, params ->
      send(parent, {:query, sql, params})
      %{rows: []}
    end

    name = :"log_store_#{System.unique_integer([:positive])}"

    start_supervised!(
      {LogStore,
       name: name,
       query_fun: query_fun,
       service: "test-service",
       environment: "test",
       release: "test@1",
       flush_interval: 60_000}
    )

    :ok =
      LogStore.record(
        :warning,
        "something happened",
        %{"guild_id" => 123},
        1_700_000_000_000_000,
        name
      )

    assert LogStore.buffered(name) == 1
    assert :ok = LogStore.flush(name)
    assert LogStore.buffered(name) == 0

    assert_receive {:query, sql, params}
    assert sql =~ "INSERT INTO app_logs"
    assert length(params) == 7
    assert Enum.at(params, 1) == "test-service"
    assert Enum.at(params, 2) == "test"
    assert Enum.at(params, 3) == "test@1"
    assert Enum.at(params, 4) == "warn"
    assert Enum.at(params, 5) == "something happened"
    assert Jason.decode!(Enum.at(params, 6)) == %{"guild_id" => 123}
    assert %DateTime{} = Enum.at(params, 0)
  end
end
