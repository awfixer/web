defmodule Kingdombot.Accounts.PlaybackCache do
  @moduledoc """
  Short-lived in-memory cache for currently-playing lookups.

  Keeps repeated `/track`, `/album`, and `/artist` calls within Spotify's
  Personal-tier request quota. Only successful playback summaries are stored
  briefly; nothing is written to disk.
  """

  use GenServer

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    GenServer.start_link(__MODULE__, %{}, name: name)
  end

  @spec get(term(), GenServer.server()) :: {:ok, term()} | :miss
  def get(key, server \\ __MODULE__) do
    GenServer.call(server, {:get, key})
  end

  @spec put(term(), term(), non_neg_integer(), GenServer.server()) :: :ok
  def put(key, value, ttl_ms, server \\ __MODULE__)
      when is_integer(ttl_ms) and ttl_ms > 0 do
    GenServer.call(server, {:put, key, value, ttl_ms})
  end

  @spec clear(GenServer.server()) :: :ok
  def clear(server \\ __MODULE__) do
    GenServer.call(server, :clear)
  end

  @impl true
  def init(_opts), do: {:ok, %{}}

  @impl true
  def handle_call({:get, key}, _from, entries) do
    now = System.monotonic_time(:millisecond)

    case Map.get(entries, key) do
      {value, expires_at} when expires_at > now ->
        {:reply, {:ok, value}, entries}

      {_value, _expires_at} ->
        {:reply, :miss, Map.delete(entries, key)}

      nil ->
        {:reply, :miss, entries}
    end
  end

  def handle_call({:put, key, value, ttl_ms}, _from, entries) do
    expires_at = System.monotonic_time(:millisecond) + ttl_ms
    entries = purge_expired(Map.put(entries, key, {value, expires_at}))
    {:reply, :ok, entries}
  end

  def handle_call(:clear, _from, _entries) do
    {:reply, :ok, %{}}
  end

  defp purge_expired(entries) do
    now = System.monotonic_time(:millisecond)
    :maps.filter(fn _key, {_value, expires_at} -> expires_at > now end, entries)
  end
end
