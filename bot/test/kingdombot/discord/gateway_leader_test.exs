defmodule Kingdombot.Discord.GatewayLeaderTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.GatewayLeader
  alias Kingdombot.TestRedis

  @lease_key "kingdombot:test:leader"

  setup do
    {:ok, redis} = start_supervised({TestRedis, []})
    parent = self()

    gateway = %{
      start: fn ->
        send(parent, {:gateway, :start})
        :ok
      end,
      stop: fn ->
        send(parent, {:gateway, :stop})
        :ok
      end
    }

    status = %{
      set_gateway_role: fn role -> send(parent, {:role, role}) end,
      refresh_shared_status: fn -> send(parent, {:status, :refresh}) end
    }

    base_opts = [
      redis: redis,
      redis_module: TestRedis,
      gateway: gateway,
      status: status,
      lease_key: @lease_key,
      machine_id: "machine-a",
      ttl_ms: 5_000,
      renew_ms: 15
    ]

    %{redis: redis, opts: base_opts}
  end

  test "acquires a free lease, starts the gateway, and renews while owner", %{opts: opts} do
    name = :"gateway_leader_#{System.unique_integer([:positive])}"
    start_supervised!({GatewayLeader, Keyword.put(opts, :name, name)})

    assert_receive {:gateway, :start}
    assert_receive {:role, :leader}
    assert GatewayLeader.leader?(name)

    assert_receive {:status, :refresh}
    assert TestRedis.lease(opts[:redis]) == "machine-a"

    calls = TestRedis.calls(opts[:redis])
    assert {:acquire, @lease_key, "machine-a", 5_000} in calls
    assert Enum.any?(calls, &match?({:renew, @lease_key, "machine-a", 5_000}, &1))
  end

  test "stays a follower when another machine owns the lease", %{redis: redis, opts: opts} do
    {:ok, true} = TestRedis.acquire_lease(redis, @lease_key, "machine-b", 5_000)

    name = :"gateway_leader_#{System.unique_integer([:positive])}"
    start_supervised!({GatewayLeader, Keyword.put(opts, :name, name)})

    refute_receive {:gateway, :start}, 50
    refute GatewayLeader.leader?(name)
    assert TestRedis.lease(redis) == "machine-b"
  end

  test "steps down and stops the gateway when renewal fails", %{redis: redis, opts: opts} do
    name = :"gateway_leader_#{System.unique_integer([:positive])}"

    start_supervised!(
      {GatewayLeader,
       opts
       |> Keyword.put(:name, name)
       |> Keyword.put(:renew_ms, 10)}
    )

    assert_receive {:gateway, :start}
    assert_receive {:role, :leader}

    TestRedis.set(redis, :renew_result, {:ok, false})
    TestRedis.set(redis, :acquire_result, {:ok, false})

    assert_receive {:gateway, :stop}
    assert_receive {:role, :follower}
    refute GatewayLeader.leader?(name)
  end

  test "releases the lease and stops the gateway on graceful shutdown", %{
    redis: redis,
    opts: opts
  } do
    name = :"gateway_leader_#{System.unique_integer([:positive])}"

    pid =
      start_supervised!(
        Supervisor.child_spec(
          {GatewayLeader, Keyword.put(opts, :name, name)},
          id: name,
          restart: :temporary
        )
      )

    assert_receive {:gateway, :start}
    assert_receive {:role, :leader}
    assert TestRedis.lease(redis) == "machine-a"

    :ok = GenServer.stop(pid)

    assert_receive {:gateway, :stop}
    assert_receive {:role, :follower}
    assert TestRedis.lease(redis) == nil
    assert Enum.any?(TestRedis.calls(redis), &match?({:release, @lease_key, "machine-a"}, &1))
  end

  test "runs as a standalone leader when Redis is not configured", %{opts: opts} do
    name = :"gateway_leader_#{System.unique_integer([:positive])}"
    standalone_opts = opts |> Keyword.put(:name, name) |> Keyword.put(:redis, nil)

    start_supervised!({GatewayLeader, standalone_opts})

    assert_receive {:gateway, :start}
    assert_receive {:role, :leader}
    assert GatewayLeader.leader?(name)
  end
end
