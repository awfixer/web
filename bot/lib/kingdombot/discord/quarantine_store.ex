defmodule Kingdombot.Discord.QuarantineStore do
  @moduledoc """
  Stores active member quarantines and their saved pre-quarantine roles.

  In production (`:quarantine_store` = `:postgres`) every read/write goes to
  the shared Neon Postgres `bot_quarantines` table so any Fly Machine can
  enforce or release a quarantine. Local dev/tests can use memory or a JSON
  file.
  """

  use GenServer

  require Logger

  alias Kingdombot.Discord.Ids

  @type entry :: %{
          guild_id: integer(),
          user_id: integer(),
          previous_roles: [integer()],
          quarantine_role_id: integer(),
          reason: String.t() | nil,
          quarantined_at: DateTime.t()
        }

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    store = resolve_store(opts)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :quarantine_file))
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

      Application.get_env(:kingdombot, :quarantine_store) == :postgres ->
        :postgres

      true ->
        if Application.get_env(:kingdombot, :quarantine_file), do: :file, else: :memory
    end
  end

  @doc "Stores or replaces a quarantine record."
  @spec put(entry(), GenServer.server()) :: :ok
  def put(record, server \\ __MODULE__) do
    GenServer.call(server, {:put, normalize_record(record)})
  end

  @doc "Returns the quarantine record for a member, or `nil`."
  @spec get(integer(), integer(), GenServer.server()) :: entry() | nil
  def get(guild_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:get, normalize_id(guild_id), normalize_id(user_id)})
  end

  @doc "Deletes a member's quarantine record."
  @spec delete(integer(), integer(), GenServer.server()) :: :ok
  def delete(guild_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:delete, normalize_id(guild_id), normalize_id(user_id)})
  end

  @doc "Lists active quarantines for a guild, ordered by user ID."
  @spec list(integer(), GenServer.server()) :: [entry()]
  def list(guild_id, server \\ __MODULE__) do
    GenServer.call(server, {:list, normalize_id(guild_id)})
  end

  @doc "Lists all active quarantines."
  @spec all(GenServer.server()) :: [entry()]
  def all(server \\ __MODULE__) do
    GenServer.call(server, :all)
  end

  @doc "Returns the number of active quarantine records."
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
  def handle_call({:put, record}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           """
           INSERT INTO bot_quarantines
             (guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (guild_id, user_id) DO UPDATE SET
             previous_roles = EXCLUDED.previous_roles,
             quarantine_role_id = EXCLUDED.quarantine_role_id,
             reason = EXCLUDED.reason,
             quarantined_at = EXCLUDED.quarantined_at
           """,
           [
             record.guild_id,
             record.user_id,
             record.previous_roles,
             record.quarantine_role_id,
             record.reason,
             record.quarantined_at
           ]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not persist quarantine to Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:put, record}, _from, state) do
    key = {record.guild_id, record.user_id}
    new_state = %{state | records: Map.put(state.records, key, record)}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:get, guild_id, user_id}, _from, %{store: :postgres} = state) do
    record =
      case db_query(
             state,
             """
             SELECT guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at
             FROM bot_quarantines
             WHERE guild_id = $1 AND user_id = $2
             """,
             [guild_id, user_id]
           ) do
        {:ok, [row]} ->
          row_to_record(row)

        {:ok, _rows} ->
          nil

        {:error, reason} ->
          Logger.warning("Could not load quarantine from Postgres: #{inspect(reason)}")
          nil
      end

    {:reply, record, state}
  end

  def handle_call({:get, guild_id, user_id}, _from, state) do
    {:reply, Map.get(state.records, {guild_id, user_id}), state}
  end

  def handle_call({:delete, guild_id, user_id}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           "DELETE FROM bot_quarantines WHERE guild_id = $1 AND user_id = $2",
           [guild_id, user_id]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not delete quarantine from Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:delete, guild_id, user_id}, _from, state) do
    new_state = %{state | records: Map.delete(state.records, {guild_id, user_id})}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:list, guild_id}, _from, %{store: :postgres} = state) do
    records =
      case db_query(
             state,
             """
             SELECT guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at
             FROM bot_quarantines
             WHERE guild_id = $1
             ORDER BY user_id
             """,
             [guild_id]
           ) do
        {:ok, rows} ->
          Enum.map(rows, &row_to_record/1)

        {:error, reason} ->
          Logger.warning("Could not list quarantines from Postgres: #{inspect(reason)}")
          []
      end

    {:reply, records, state}
  end

  def handle_call({:list, guild_id}, _from, state) do
    records =
      state.records
      |> Map.values()
      |> Enum.filter(&(&1.guild_id == guild_id))
      |> Enum.sort_by(& &1.user_id)

    {:reply, records, state}
  end

  def handle_call(:all, _from, %{store: :postgres} = state) do
    records =
      case db_query(
             state,
             """
             SELECT guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at
             FROM bot_quarantines
             ORDER BY guild_id, user_id
             """,
             []
           ) do
        {:ok, rows} ->
          Enum.map(rows, &row_to_record/1)

        {:error, reason} ->
          Logger.warning("Could not load quarantines from Postgres: #{inspect(reason)}")
          []
      end

    {:reply, records, state}
  end

  def handle_call(:all, _from, state) do
    records =
      state.records
      |> Map.values()
      |> Enum.sort_by(&{&1.guild_id, &1.user_id})

    {:reply, records, state}
  end

  def handle_call(:count, _from, %{store: :postgres} = state) do
    count =
      case db_query(state, "SELECT count(*) FROM bot_quarantines", []) do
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

  defp row_to_record([
         guild_id,
         user_id,
         previous_roles,
         quarantine_role_id,
         reason,
         quarantined_at
       ]) do
    normalize_record(%{
      guild_id: guild_id,
      user_id: user_id,
      previous_roles: previous_roles || [],
      quarantine_role_id: quarantine_role_id,
      reason: reason,
      quarantined_at: quarantined_at
    })
  end

  defp normalize_record(record) when is_map(record) do
    %{
      guild_id: normalize_id(fetch(record, :guild_id)),
      user_id: normalize_id(fetch(record, :user_id)),
      previous_roles: normalize_ids(fetch(record, :previous_roles, [])),
      quarantine_role_id: normalize_id(fetch(record, :quarantine_role_id)),
      reason: normalize_string(fetch(record, :reason)),
      quarantined_at: normalize_datetime(fetch(record, :quarantined_at))
    }
  end

  defp fetch(map, key, default \\ nil) do
    case Map.fetch(map, key) do
      {:ok, value} -> value
      :error -> Map.get(map, Atom.to_string(key), default)
    end
  end

  defp normalize_string(value) when is_binary(value), do: value
  defp normalize_string(_value), do: nil

  defp normalize_ids(values) when is_list(values) do
    values
    |> Enum.flat_map(fn value ->
      case Ids.parse(value) do
        {:ok, id} -> [id]
        :error -> []
      end
    end)
    |> Enum.uniq()
    |> Enum.sort()
  end

  defp normalize_ids(_value), do: []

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

  defp normalize_id(id) do
    case Ids.parse(id) do
      {:ok, integer} -> integer
      :error -> id
    end
  end

  defp load_records(nil), do: %{}

  defp load_records(file) do
    case File.read(file) do
      {:ok, contents} ->
        parse_records(contents, file)

      {:error, :enoent} ->
        %{}

      {:error, reason} ->
        Logger.warning("Could not read quarantines file #{file}: #{inspect(reason)}")
        %{}
    end
  end

  defp parse_records(contents, file) do
    with {:ok, %{"quarantines" => entries}} when is_list(entries) <- Jason.decode(contents) do
      entries
      |> Enum.reduce(%{}, fn entry, acc ->
        case normalize_record(entry) do
          %{guild_id: guild_id, user_id: user_id}
          when is_integer(guild_id) and is_integer(user_id) and
                 guild_id > 0 and user_id > 0 ->
            Map.put(acc, {guild_id, user_id}, normalize_record(entry))

          _other ->
            acc
        end
      end)
    else
      _other ->
        quarantine_or_block(file)
        %{}
    end
  end

  defp quarantine_or_block(file) do
    case Kingdombot.Persistence.quarantine_corrupt(file) do
      :quarantined -> :ok
      :blocked -> raise "quarantines file #{file} is invalid"
    end
  end

  defp persist(%{file: nil}), do: :ok

  defp persist(%{file: file, records: records}) do
    payload = %{
      "quarantines" =>
        records
        |> Map.values()
        |> Enum.sort_by(&{&1.guild_id, &1.user_id})
        |> Enum.map(fn record ->
          %{
            "guild_id" => Integer.to_string(record.guild_id),
            "user_id" => Integer.to_string(record.user_id),
            "previous_roles" => Enum.map(record.previous_roles, &Integer.to_string/1),
            "quarantine_role_id" => Integer.to_string(record.quarantine_role_id),
            "reason" => record.reason,
            "quarantined_at" => DateTime.to_iso8601(record.quarantined_at)
          }
        end)
    }

    case Kingdombot.Persistence.write(file, Jason.encode!(payload)) do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not persist quarantines to #{file}: #{inspect(reason)}")
        :ok
    end
  end
end
