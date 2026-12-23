defmodule Kingdombot.StatusTest do
  use ExUnit.Case, async: true

  alias Kingdombot.{Status, TestRedis}

  test "followers merge cached shared gateway status into summaries" do
    {:ok, redis} = start_supervised({TestRedis, []})
    name = :"status_#{System.unique_integer([:positive])}"

    start_supervised!(
      {Status,
       name: name, redis: redis, redis_module: TestRedis, bot_enabled: true, shared_key: "gw"}
    )

    assert %{discord: %{state: :disconnected, bot_enabled: true}} = Status.summary(name)

    send(
      name,
      {:shared_status, {:ok, %{"state" => "connected", "username" => "bot", "guilds" => 1}}}
    )

    assert %{
             discord: %{state: :connected, username: "bot", guilds: 1, bot_enabled: true}
           } = Status.summary(name)
  end

  test "leaders publish ready state to shared status" do
    {:ok, redis} = start_supervised({TestRedis, []})
    name = :"status_#{System.unique_integer([:positive])}"

    start_supervised!(
      {Status,
       name: name, redis: redis, redis_module: TestRedis, bot_enabled: true, shared_key: "gw"}
    )

    Status.set_gateway_role(:leader, name)
    Status.set_discord_ready(%{username: "leaderbot", guilds: 1}, name)

    assert %{discord: %{state: :connected, username: "leaderbot"}} = Status.summary(name)
    assert eventually(fn -> TestRedis.data(redis, "gw") != nil end)

    assert %{
             "state" => "connected",
             "username" => "leaderbot",
             "guilds" => 1
           } = TestRedis.data(redis, "gw")
  end

  defp eventually(fun, attempts \\ 50) do
    cond do
      fun.() ->
        true

      attempts <= 1 ->
        false

      true ->
        :erlang.yield()
        eventually(fun, attempts - 1)
    end
  end
end
