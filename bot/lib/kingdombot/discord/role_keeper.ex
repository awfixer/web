defmodule Kingdombot.Discord.RoleKeeper do
  @moduledoc """
  Stores sticky role assignments `(guild_id, role_id, user_id)`.

  In production (`:role_keeper_store` = `:postgres`) every read/write goes to
  the shared Neon Postgres `bot_sticky_roles` table so any Fly Machine can
  assign and enforce roles. Local dev/tests can still use an in-memory or JSON
  file store.
  """

  use GenServer

  require Logger

  alias Kingdombot.Discord.Ids

  @type assignment :: %{guild_id: integer(), role_id: integer(), user_id: integer()}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    store = resolve_store(opts)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :sticky_roles_file))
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

      Application.get_env(:kingdombot, :role_keeper_store) == :postgres ->
        :postgres

      true ->
        if Application.get_env(:kingdombot, :sticky_roles_file), do: :file, else: :memory
    end
  end

  @doc "Records a sticky role assignment for a user."
  @spec assign(integer(), integer(), integer(), GenServer.server()) :: :ok
  def assign(guild_id, role_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:assign, normalize_tuple(guild_id, role_id, user_id)})
  end

  @doc "Removes one sticky role assignment."
  @spec unassign(integer(), integer(), integer(), GenServer.server()) :: :ok
  def unassign(guild_id, role_id, user_id, server \\ __MODULE__) do
    GenServer.call(server, {:unassign, normalize_tuple(guild_id, role_id, user_id)})
  end

  @doc "Removes every sticky assignment for a deleted role."
  @spec remove_role(integer(), integer(), GenServer.server()) :: :ok
  def remove_role(guild_id, role_id, server \\ __MODULE__) do
    GenServer.call(server, {:remove_role, normalize_id(guild_id), normalize_id(role_id)})
  end

  @doc """
  Returns sticky roles for a member that are absent from `current_role_ids`.
  """
  @spec missing_roles(integer(), integer(), [integer()], GenServer.server()) :: [integer()]
  def missing_roles(guild_id, user_id, current_role_ids, server \\ __MODULE__)
      when is_list(current_role_ids) do
    GenServer.call(
      server,
      {:missing_roles, normalize_id(guild_id), normalize_id(user_id), current_role_ids}
    )
  end

  @doc "Returns all sticky assignments."
  @spec assignments(GenServer.server()) :: [assignment()]
  def assignments(server \\ __MODULE__) do
    GenServer.call(server, :assignments)
  end

  @doc "Returns the number of sticky assignments."
  @spec count(GenServer.server()) :: non_neg_integer()
  def count(server \\ __MODULE__) do
    GenServer.call(server, :count)
  end

  @impl true
  def init(%{store: :postgres} = config) do
    {:ok, %{store: :postgres, db: config.db, db_server: config.db_server}}
  end

  def init(%{store: store, file: file}) do
    {:ok, %{store: store, file: file, assignments: load_assignments(file)}}
  end

  @impl true
  def handle_call({:assign, {guild_id, role_id, user_id}}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           """
           INSERT INTO bot_sticky_roles (guild_id, role_id, user_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (guild_id, role_id, user_id) DO NOTHING
           """,
           [guild_id, role_id, user_id]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not persist sticky role to Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:assign, assignment}, _from, state) do
    if MapSet.member?(state.assignments, assignment) do
      {:reply, :ok, state}
    else
      new_state = %{state | assignments: MapSet.put(state.assignments, assignment)}
      persist(new_state)
      {:reply, :ok, new_state}
    end
  end

  def handle_call({:unassign, {guild_id, role_id, user_id}}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           "DELETE FROM bot_sticky_roles WHERE guild_id = $1 AND role_id = $2 AND user_id = $3",
           [guild_id, role_id, user_id]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not remove sticky role from Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:unassign, assignment}, _from, state) do
    if MapSet.member?(state.assignments, assignment) do
      new_state = %{state | assignments: MapSet.delete(state.assignments, assignment)}
      persist(new_state)
      {:reply, :ok, new_state}
    else
      {:reply, :ok, state}
    end
  end

  def handle_call({:remove_role, guild_id, role_id}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           "DELETE FROM bot_sticky_roles WHERE guild_id = $1 AND role_id = $2",
           [guild_id, role_id]
         ) do
      {:ok, _result} ->
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not remove sticky role from Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
  end

  def handle_call({:remove_role, guild_id, role_id}, _from, state) do
    remaining =
      Enum.reject(state.assignments, fn {guild, role, _user} ->
        guild == guild_id and role == role_id
      end)

    new_assignments = MapSet.new(remaining)

    if MapSet.size(new_assignments) == MapSet.size(state.assignments) do
      {:reply, :ok, state}
    else
      new_state = %{state | assignments: new_assignments}
      persist(new_state)
      {:reply, :ok, new_state}
    end
  end

  def handle_call(
        {:missing_roles, guild_id, user_id, current_role_ids},
        _from,
        %{store: :postgres} = state
      ) do
    missing =
      case db_query(
             state,
             """
             SELECT role_id FROM bot_sticky_roles
             WHERE guild_id = $1 AND user_id = $2 AND NOT (role_id = ANY($3::bigint[]))
             ORDER BY role_id
             """,
             [guild_id, user_id, current_role_ids]
           ) do
        {:ok, rows} ->
          Enum.map(rows, fn [role_id] -> role_id end)

        {:error, reason} ->
          Logger.warning("Could not load sticky roles from Postgres: #{inspect(reason)}")
          []
      end

    {:reply, missing, state}
  end

  def handle_call({:missing_roles, guild_id, user_id, current_role_ids}, _from, state) do
    current = MapSet.new(current_role_ids)

    missing =
      state.assignments
      |> Enum.filter(fn {guild, _role, user} -> guild == guild_id and user == user_id end)
      |> Enum.map(fn {_guild, role, _user} -> role end)
      |> Enum.reject(&MapSet.member?(current, &1))
      |> Enum.sort()

    {:reply, missing, state}
  end

  def handle_call(:assignments, _from, %{store: :postgres} = state) do
    assignments =
      case db_query(
             state,
             "SELECT guild_id, role_id, user_id FROM bot_sticky_roles ORDER BY guild_id, role_id, user_id",
             []
           ) do
        {:ok, rows} ->
          Enum.map(rows, fn [guild_id, role_id, user_id] ->
            %{guild_id: guild_id, role_id: role_id, user_id: user_id}
          end)

        {:error, reason} ->
          Logger.warning("Could not load sticky roles from Postgres: #{inspect(reason)}")
          []
      end

    {:reply, assignments, state}
  end

  def handle_call(:assignments, _from, state) do
    assignments =
      state.assignments
      |> Enum.map(fn {guild_id, role_id, user_id} ->
        %{guild_id: guild_id, role_id: role_id, user_id: user_id}
      end)
      |> Enum.sort_by(&{&1.guild_id, &1.role_id, &1.user_id})

    {:reply, assignments, state}
  end

  def handle_call(:count, _from, %{store: :postgres} = state) do
    count =
      case db_query(state, "SELECT count(*) FROM bot_sticky_roles", []) do
        {:ok, [[count]]} when is_integer(count) -> count
        _other -> 0
      end

    {:reply, count, state}
  end

  def handle_call(:count, _from, state) do
    {:reply, MapSet.size(state.assignments), state}
  end

  defp db_query(state, sql, params) do
    case state.db.query(sql, params, server: state.db_server) do
      {:ok, %{rows: rows}} -> {:ok, rows}
      {:ok, rows} when is_list(rows) -> {:ok, rows}
      {:error, reason} -> {:error, reason}
      other -> {:error, other}
    end
  end

  defp normalize_tuple(guild_id, role_id, user_id) do
    {normalize_id(guild_id), normalize_id(role_id), normalize_id(user_id)}
  end

  defp normalize_id(id) do
    case Ids.parse(id) do
      {:ok, integer} -> integer
      :error -> id
    end
  end

  defp load_assignments(nil), do: MapSet.new()

  defp load_assignments(file) do
    case File.read(file) do
      {:ok, contents} ->
        parse_assignments(contents, file)

      {:error, :enoent} ->
        MapSet.new()

      {:error, reason} ->
        Logger.warning("Could not read sticky roles file #{file}: #{inspect(reason)}")
        MapSet.new()
    end
  end

  defp parse_assignments(contents, file) do
    with {:ok, %{"assignments" => entries}} when is_list(entries) <- Jason.decode(contents) do
      entries
      |> Enum.flat_map(fn
        %{"guild_id" => guild_id, "role_id" => role_id, "user_id" => user_id} ->
          with {:ok, guild} <- Ids.parse(guild_id),
               {:ok, role} <- Ids.parse(role_id),
               {:ok, user} <- Ids.parse(user_id) do
            [{guild, role, user}]
          else
            _ -> []
          end

        _other ->
          []
      end)
      |> MapSet.new()
    else
      _ ->
        # A corrupt file boots with empty state, and the next persist would
        # overwrite it — move the original aside first.
        quarantine_or_block(file)
        MapSet.new()
    end
  end

  defp quarantine_or_block(file) do
    case Kingdombot.Persistence.quarantine_corrupt(file) do
      :quarantined -> :ok
      # Fail fast: empty state must not silently replace an unreadable file.
      :blocked -> raise "sticky roles file #{file} is invalid"
    end
  end

  defp persist(%{file: nil}), do: :ok

  defp persist(%{file: file, assignments: assignments}) do
    payload = %{
      "assignments" =>
        assignments
        |> Enum.map(fn {guild_id, role_id, user_id} ->
          %{
            "guild_id" => Integer.to_string(guild_id),
            "role_id" => Integer.to_string(role_id),
            "user_id" => Integer.to_string(user_id)
          }
        end)
        |> Enum.sort_by(&{&1["guild_id"], &1["role_id"], &1["user_id"]})
    }

    json = Jason.encode!(payload)

    case Kingdombot.Persistence.write(file, json) do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not persist sticky roles to #{file}: #{inspect(reason)}")
        :ok
    end
  end
end
