defmodule Kingdombot.Accounts.PlaybackCacheTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Accounts.PlaybackCache

  test "stores, retrieves, and clears cached playback results" do
    name = :"playback_cache_#{System.unique_integer([:positive])}"
    start_supervised!(Supervisor.child_spec({PlaybackCache, name: name}, id: name))

    assert PlaybackCache.get(:key, name) == :miss
    assert :ok = PlaybackCache.put(:key, {:ok, %{name: "Track"}}, 10_000, name)
    assert PlaybackCache.get(:key, name) == {:ok, {:ok, %{name: "Track"}}}
    assert :ok = PlaybackCache.clear(name)
    assert PlaybackCache.get(:key, name) == :miss
  end

  test "ignores expired entries" do
    name = :"playback_cache_#{System.unique_integer([:positive])}"
    start_supervised!(Supervisor.child_spec({PlaybackCache, name: name}, id: name))

    assert :ok = PlaybackCache.put(:key, :value, 1, name)
    # Force the entry to look expired without sleeping.
    now = System.monotonic_time(:millisecond)

    :sys.replace_state(name, fn state ->
      Map.new(state, fn {key, {value, _expires_at}} -> {key, {value, now - 1}} end)
    end)

    assert PlaybackCache.get(:key, name) == :miss
  end
end
