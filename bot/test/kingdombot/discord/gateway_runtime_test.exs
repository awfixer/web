defmodule Kingdombot.Discord.GatewayRuntimeTest do
  use ExUnit.Case, async: false

  alias Kingdombot.Discord.Gateway

  defmodule DummyChild do
    use GenServer
    def start_link(_), do: GenServer.start_link(__MODULE__, [], [])
    def init(_), do: {:ok, %{}}
  end

  test "Gateway.stop stops gateway shards without stopping the Nostrum runtime" do
    start_supervised!({DynamicSupervisor, name: Nostrum.Shard.Supervisor, strategy: :one_for_one})

    {:ok, pid} =
      DynamicSupervisor.start_child(
        Nostrum.Shard.Supervisor,
        %{id: :dummy_shard, start: {DummyChild, :start_link, [[]]}}
      )

    assert :ok = Gateway.stop()
    refute Process.alive?(pid)
    assert Process.alive?(Process.whereis(Nostrum.Shard.Supervisor))
  end
end
