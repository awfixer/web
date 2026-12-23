defmodule Kingdombot.Accounts.PlaybackCache do
  @moduledoc """
  Short-lived cache for currently-playing lookups.

  Keeps repeated `/track`, `/album`, and `/artist` calls within Spotify's
  Personal-tier request quota. Entries are always kept in local memory and,
  when Upstash Redis is configured, mirrored to a shared Redis key so every
  Fly Machine sees the same warm cache. Only successful playback summaries are
  stored briefly; nothing is written to disk.
  """

  use GenServer

  alias Kingdombot.Redis

  @default_redis_timeout_ms 250
  @default_local_ttl_ms 1_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    GenServer.start_link(__MODULE__, opts, name: name)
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

  @doc false
  def redis_key(key) do
    case key do
      {:spotify_playback, user_id, account_id} ->
        "kingdombot:playback:#{user_id}:#{account_id}"

      other ->
        encoded = other |> :erlang.term_to_binary() |> Base.url_encode64(padding: false)
        "kingdombot:cache:" <> encoded
    end
  end

  @impl true
  def init(opts) do
    redis =
      case Keyword.fetch(opts, :redis) do
        {:ok, redis} -> redis
        :error -> Redis.conn()
      end

    {:ok,
     %{
       entries: %{},
       redis: redis,
       redis_module: Keyword.get(opts, :redis_module, Redis),
       redis_timeout: Keyword.get(opts, :redis_timeout, @default_redis_timeout_ms),
       local_ttl_ms: Keyword.get(opts, :local_ttl_ms, @default_local_ttl_ms),
       redis_keys: MapSet.new()
     }}
  end

  @impl true
  def handle_call({:get, key}, _from, state) do
    now = System.monotonic_time(:millisecond)

    case Map.get(state.entries, key) do
      {value, expires_at} when expires_at > now ->
        {:reply, {:ok, value}, state}

      {_value, _expires_at} ->
        state = %{state | entries: Map.delete(state.entries, key)}
        get_shared(key, state)

      nil ->
        get_shared(key, state)
    end
  end

  def handle_call({:put, key, value, ttl_ms}, _from, state) do
    now = System.monotonic_time(:millisecond)
    entries = purge_expired(state.entries, now)
    entries = Map.put(entries, key, {value, now + ttl_ms})
    state = %{state | entries: entries}
    state = put_shared(key, value, ttl_ms, state)
    {:reply, :ok, state}
  end

  def handle_call(:clear, _from, state) do
    delete_shared(state.redis_keys, state)
    {:reply, :ok, %{state | entries: %{}, redis_keys: MapSet.new()}}
  end

  defp get_shared(_key, %{redis: nil} = state), do: {:reply, :miss, state}

  defp get_shared(key, state) do
    redis_key = redis_key(key)
    opts = [timeout: state.redis_timeout]

    case state.redis_module.get_json(state.redis, redis_key, opts) do
      {:ok, encoded} ->
        case decode_value(encoded) do
          {:ok, value} ->
            now = System.monotonic_time(:millisecond)

            entries =
              Map.put(state.entries, key, {value, now + state.local_ttl_ms})

            {:reply, {:ok, value}, %{state | entries: entries}}

          :error ->
            {:reply, :miss, state}
        end

      :error ->
        {:reply, :miss, state}
    end
  end

  defp put_shared(_key, _value, _ttl_ms, %{redis: nil} = state), do: state

  defp put_shared(key, value, ttl_ms, state) do
    redis_key = redis_key(key)
    ttl_seconds = max(div(ttl_ms + 999, 1000), 1)
    opts = [timeout: state.redis_timeout]

    _ =
      state.redis_module.set_json(
        state.redis,
        redis_key,
        %{"t" => encode_term(value)},
        ttl_seconds,
        opts
      )

    %{state | redis_keys: MapSet.put(state.redis_keys, redis_key)}
  end

  defp delete_shared(_keys, %{redis: nil}), do: :ok

  defp delete_shared(keys, state) do
    opts = [timeout: state.redis_timeout]

    Enum.each(keys, fn key ->
      _ = state.redis_module.delete(state.redis, key, opts)
    end)

    :ok
  end

  defp encode_term(value) do
    value
    |> :erlang.term_to_binary()
    |> Base.encode64()
  end

  defp decode_value(%{"t" => encoded}) when is_binary(encoded) do
    with {:ok, binary} <- Base.decode64(encoded),
         {:ok, value} <- safe_binary_to_term(binary) do
      {:ok, value}
    else
      _other -> :error
    end
  end

  defp decode_value(_other), do: :error

  defp safe_binary_to_term(binary) do
    try do
      {:ok, :erlang.binary_to_term(binary, [:safe])}
    rescue
      ArgumentError -> :error
    end
  end

  defp purge_expired(entries, now) do
    :maps.filter(fn _key, {_value, expires_at} -> expires_at > now end, entries)
  end
end
