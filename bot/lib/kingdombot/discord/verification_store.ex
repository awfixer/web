defmodule Kingdombot.Discord.VerificationStore do
  @moduledoc """
  Pending/verified membership state for the Discord verification kick policy.

  A row is created when a member joins without the Verified role. Once the
  member has the Verified role the row is marked verified and is never kicked
  later if their subscription lapses (Discord removes the role instead). In
  production every read/write uses the shared Neon Postgres
  `bot_member_verifications` table so any Fly Machine sees the same grace
  clock; tests/local dev use memory or a JSON file.
  """

  use GenServer

  require Logger

  alias Kingdombot.Discord.Ids

  @type entry :: %{
          guild_id: integer(),
          user_id: integer(),
          pending_since: DateTime.t(),
          verified_at: DateTime.t() | nil
        }

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    store = resolve_store(opts)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :verification_file))
    db = Keyword.get(opts, :db, Kingdombot.DB)
    db_server = Keyword.get(opts, :db_server, Kingdombot.DB)

    GenServer.start_link(
      __MODULE__,
      %{store: store, file: file, db: db, db_server: db_server},
      name: name
    )
  end

  defp resolve_store(opts) do
    cond do
      Keyword.has_key?(opts, :store) ->
        Keyword.fetch!(opts, :store)

      Keyword.has_key?(opts, :file) ->
        if Keyword.get(opts, :file), do: :file, else: :memory

      Application.get_env(:kingdombot, :verification_store) == :postgres ->
        :postgres

      true ->
        if Application.get_env(:kingdombot, :verification_file), do: :file, else: :memory
    end
  end

  @doc "Records a (re)joining member as pending verification."
  @spec mark_pending(integer(), integer(), keyword()) :: :ok
  def mark_pending(guild_id, user_id, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    server = Keyword.get(opts, :store, __MODULE__)
    GenServer.call(server, {:mark_pending, normalize_id(guild_id), normalize_id(user_id), now})
  end

  @doc "Marks a member as having verified (never targeted by the kick sweep)."
  @spec mark_verified(integer(), integer(), keyword()) :: :ok
  def mark_verified(guild_id, user_id, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    server = Keyword.get(opts, :store, __MODULE__)
    GenServer.call(server, {:mark_verified, normalize_id(guild_id), normalize_id(user_id), now})
  end

  @spec delete(integer(), integer(), GenServer.server()) :: :ok
  def delete(guild_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:delete, normalize_id(guild_id), normalize_id(user_id)})
  end

  @spec get(integer(), integer(), GenServer.server()) :: entry() | nil
  def get(guild_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:get, normalize_id(guild_id), normalize_id(user_id)})
  end

  @doc "Pending (never-verified) members whose grace window ended by `cutoff`."
  @spec list_due(integer(), DateTime.t(), pos_integer(), GenServer.server()) :: [entry()]
  def list_due(guild_id, %DateTime{} = cutoff, limit \\ 100, server \\ __MODULE__) do
    GenServer.call(server, {:list_due, normalize_id(guild_id), cutoff, limit})
  end

  @spec count(GenServer.server()) :: non_neg_integer()
  def count(server \\ __MODULE__) do
    GenServer.call(server, :count)
  end

  @impl true
  def init(%{store: :postgres} = config) do
    {:ok, %{store: :postgres, db: config.db, db_server: config.db_server}}
  end

  def init(%{store: store, file: file}) do
    {:ok, %{store: store, file: file, records: load_records(file)}}
  end

  @impl true
  def handle_call({:mark_pending, guild_id, user_id, now}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           """
           INSERT INTO bot_member_verifications
             (guild_id, user_id, pending_since, verified_at, updated_at)
           VALUES ($1, $2, $3, NULL, now())
           ON CONFLICT (guild_id, user_id) DO UPDATE SET
             pending_since = EXCLUDED.pending_since,
             verified_at = NULL,
             updated_at = now()
           """,
           [guild_id, user_id, now]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not persist pending verification to Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:mark_pending, guild_id, user_id, now}, _from, state) do
    record = %{guild_id: guild_id, user_id: user_id, pending_since: now, verified_at: nil}
    new_state = %{state | records: Map.put(state.records, {guild_id, user_id}, record)}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:mark_verified, guild_id, user_id, now}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           """
           INSERT INTO bot_member_verifications
             (guild_id, user_id, pending_since, verified_at, updated_at)
           VALUES ($1, $2, $3, $3, now())
           ON CONFLICT (guild_id, user_id) DO UPDATE SET
             verified_at = EXCLUDED.verified_at,
             updated_at = now()
           """,
           [guild_id, user_id, now]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not mark verification in Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:mark_verified, guild_id, user_id, now}, _from, state) do
    existing = Map.get(state.records, {guild_id, user_id})

    record = %{
      guild_id: guild_id,
      user_id: user_id,
      pending_since: (existing && existing.pending_since) || now,
      verified_at: now
    }

    new_state = %{state | records: Map.put(state.records, {guild_id, user_id}, record)}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:delete, guild_id, user_id}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           "DELETE FROM bot_member_verifications WHERE guild_id = $1 AND user_id = $2",
           [guild_id, user_id]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not delete verification from Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:delete, guild_id, user_id}, _from, state) do
    new_state = %{state | records: Map.delete(state.records, {guild_id, user_id})}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:get, guild_id, user_id}, _from, %{store: :postgres} = state) do
    record =
      case db_query(
             state,
             """
             SELECT guild_id, user_id, pending_since, verified_at
             FROM bot_member_verifications
             WHERE guild_id = $1 AND user_id = $2
             """,
             [guild_id, user_id]
           ) do
        {:ok, [row]} ->
          row_to_record(row)

        {:ok, _rows} ->
          nil

        {:error, reason} ->
          Logger.warning("Could not load verification from Postgres: #{inspect(reason)}")
          nil
      end

    {:reply, record, state}
  end

  def handle_call({:get, guild_id, user_id}, _from, state) do
    {:reply, Map.get(state.records, {guild_id, user_id}), state}
  end

  def handle_call({:list_due, guild_id, cutoff, limit}, _from, %{store: :postgres} = state) do
    records =
      case db_query(
             state,
             """
             SELECT guild_id, user_id, pending_since, verified_at
             FROM bot_member_verifications
             WHERE guild_id = $1 AND verified_at IS NULL AND pending_since <= $2
             ORDER BY pending_since
             LIMIT $3
             """,
             [guild_id, cutoff, limit]
           ) do
        {:ok, rows} ->
          Enum.map(rows, &row_to_record/1)

        {:error, reason} ->
          Logger.warning("Could not list due verifications from Postgres: #{inspect(reason)}")
          []
      end

    {:reply, records, state}
  end

  def handle_call({:list_due, guild_id, cutoff, limit}, _from, state) do
    records =
      state.records
      |> Map.values()
      |> Enum.filter(
        &(&1.guild_id == guild_id and is_nil(&1.verified_at) and
            DateTime.compare(&1.pending_since, cutoff) != :gt)
      )
      |> Enum.sort_by(& &1.pending_since, DateTime)
      |> Enum.take(limit)

    {:reply, records, state}
  end

  def handle_call(:count, _from, %{store: :postgres} = state) do
    count =
      case db_query(state, "SELECT count(*) FROM bot_member_verifications", []) do
        {:ok, [[count]]} when is_integer(count) -> count
        _other -> 0
      end

    {:reply, count, state}
  end

  def handle_call(:count, _from, state) do
    {:reply, map_size(state.records), state}
  end

  defp db_query(state, sql, params) do
    case state.db.query(sql, params, server: state.db_server) do
      {:ok, %{rows: rows}} -> {:ok, rows}
      {:ok, rows} when is_list(rows) -> {:ok, rows}
      {:error, reason} -> {:error, reason}
      other -> {:error, other}
    end
  end

  defp row_to_record([guild_id, user_id, pending_since, verified_at]) do
    %{
      guild_id: normalize_id(guild_id),
      user_id: normalize_id(user_id),
      pending_since: normalize_datetime(pending_since),
      verified_at: normalize_datetime_or_nil(verified_at)
    }
  end

  defp normalize_id(id) do
    case Ids.parse(id) do
      {:ok, integer} -> integer
      :error -> id
    end
  end

  defp normalize_datetime(%DateTime{} = datetime), do: datetime

  defp normalize_datetime(%NaiveDateTime{} = datetime),
    do: DateTime.from_naive!(datetime, "Etc/UTC")

  defp normalize_datetime(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, datetime, _offset} -> datetime
      _other -> DateTime.utc_now()
    end
  end

  defp normalize_datetime(_value), do: DateTime.utc_now()

  defp normalize_datetime_or_nil(nil), do: nil
  defp normalize_datetime_or_nil(value), do: normalize_datetime(value)

  defp load_records(nil), do: %{}

  defp load_records(file) do
    case File.read(file) do
      {:ok, contents} ->
        case Jason.decode(contents) do
          {:ok, %{"verifications" => entries}} when is_list(entries) ->
            Enum.reduce(entries, %{}, fn entry, acc ->
              guild_id = normalize_id(entry["guild_id"])
              user_id = normalize_id(entry["user_id"])

              if is_integer(guild_id) and is_integer(user_id) do
                record = %{
                  guild_id: guild_id,
                  user_id: user_id,
                  pending_since: normalize_datetime(entry["pending_since"]),
                  verified_at: normalize_datetime_or_nil(entry["verified_at"])
                }

                Map.put(acc, {guild_id, user_id}, record)
              else
                acc
              end
            end)

          _other ->
            %{}
        end

      {:error, :enoent} ->
        %{}

      {:error, reason} ->
        Logger.warning("Could not read verifications file #{file}: #{inspect(reason)}")
        %{}
    end
  end

  defp persist(%{file: nil}), do: :ok

  defp persist(%{file: file, records: records}) do
    payload = %{
      "verifications" =>
        records
        |> Map.values()
        |> Enum.sort_by(&{&1.guild_id, &1.user_id})
        |> Enum.map(fn record ->
          %{
            "guild_id" => Integer.to_string(record.guild_id),
            "user_id" => Integer.to_string(record.user_id),
            "pending_since" => DateTime.to_iso8601(record.pending_since),
            "verified_at" =>
              if(record.verified_at, do: DateTime.to_iso8601(record.verified_at), else: nil)
          }
        end)
    }

    case Kingdombot.Persistence.write(file, Jason.encode!(payload)) do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not persist verifications to #{file}: #{inspect(reason)}")
        :ok
    end
  end
end
