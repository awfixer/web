defmodule Kingdombot.TestRedis do
  @moduledoc false

  # Agent-backed fake for `Kingdombot.Redis` used by GatewayLeader/Status tests.
  # The Agent pid is passed as the `conn` argument to the Redis module functions.

  use Agent

  @spec start_link(keyword()) :: Agent.on_start()
  def start_link(opts \\ []) do
    Agent.start_link(
      fn ->
        %{
          data: %{},
          calls: [],
          lease: nil,
          renew_result: :auto,
          acquire_result: :auto
        }
      end,
      opts
    )
  end

  def set(agent, key, value) when key in [:renew_result, :acquire_result] do
    Agent.update(agent, &Map.put(&1, key, value))
  end

  def calls(agent) do
    Agent.get(agent, fn state -> Enum.reverse(state.calls) end)
  end

  def lease(agent) do
    Agent.get(agent, fn state -> state.lease end)
  end

  def data(agent, key) do
    Agent.get(agent, fn state -> Map.get(state.data, key) end)
  end

  def acquire_lease(agent, key, value, ttl_ms) do
    Agent.get_and_update(agent, fn state ->
      call = {:acquire, key, value, ttl_ms}

      result =
        case state.acquire_result do
          :auto ->
            if is_nil(state.lease) or state.lease == value do
              {:ok, true}
            else
              {:ok, false}
            end

          configured ->
            configured
        end

      lease =
        case result do
          {:ok, true} -> value
          _other -> state.lease
        end

      {result, %{state | calls: [call | state.calls], lease: lease}}
    end)
  end

  def renew_lease(agent, key, value, ttl_ms) do
    Agent.get_and_update(agent, fn state ->
      call = {:renew, key, value, ttl_ms}

      result =
        case state.renew_result do
          :auto ->
            if state.lease == value, do: {:ok, true}, else: {:ok, false}

          configured ->
            configured
        end

      lease =
        case result do
          {:ok, false} -> nil
          _other -> state.lease
        end

      {result, %{state | calls: [call | state.calls], lease: lease}}
    end)
  end

  def release_lease(agent, key, value) do
    Agent.get_and_update(agent, fn state ->
      call = {:release, key, value}

      lease =
        if state.lease == value do
          nil
        else
          state.lease
        end

      {:ok, %{state | calls: [call | state.calls], lease: lease}}
    end)
  end

  def get_json(agent, key, _opts \\ []) do
    Agent.get_and_update(agent, fn state ->
      result =
        case Map.fetch(state.data, key) do
          {:ok, value} -> {:ok, value}
          :error -> :error
        end

      {result, %{state | calls: [{:get_json, key} | state.calls]}}
    end)
  end

  def set_json(agent, key, value, ttl_seconds, _opts \\ []) do
    Agent.update(agent, fn state ->
      %{
        state
        | data: Map.put(state.data, key, value),
          calls: [{:set_json, key, value, ttl_seconds} | state.calls]
      }
    end)
  end

  def delete(agent, key, _opts \\ []) do
    Agent.update(agent, fn state ->
      %{state | data: Map.delete(state.data, key), calls: [{:delete, key} | state.calls]}
    end)
  end
end
