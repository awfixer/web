defmodule Kingdombot.Discord.RoleKeeper do
  @moduledoc """
  Stores sticky role assignments `(guild_id, role_id, user_id)`.

  Assignments are persisted to a JSON file when `STICKY_ROLES_FILE` (or the
  `:sticky_roles_file` application env) is configured, so sticky roles survive
  bot restarts and deploys. When no file is configured, state is in-memory only.
  """

  use GenServer

  require Logger

  alias Kingdombot.Discord.Ids

  @type assignment :: %{guild_id: integer(), role_id: integer(), user_id: integer()}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :sticky_roles_file))
    GenServer.start_link(__MODULE__, %{file: file}, name: name)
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
  def init(%{file: file}) do
    {:ok, %{file: file, assignments: load_assignments(file)}}
  end

  @impl true
  def handle_call({:assign, assignment}, _from, state) do
    if MapSet.member?(state.assignments, assignment) do
      {:reply, :ok, state}
    else
      new_state = %{state | assignments: MapSet.put(state.assignments, assignment)}
      persist(new_state)
      {:reply, :ok, new_state}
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

  def handle_call(:assignments, _from, state) do
    assignments =
      state.assignments
      |> Enum.map(fn {guild_id, role_id, user_id} ->
        %{guild_id: guild_id, role_id: role_id, user_id: user_id}
      end)
      |> Enum.sort_by(&{&1.guild_id, &1.role_id, &1.user_id})

    {:reply, assignments, state}
  end

  def handle_call(:count, _from, state) do
    {:reply, MapSet.size(state.assignments), state}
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
        quarantine_corrupt_file(file)
        MapSet.new()
    end
  end

  defp quarantine_corrupt_file(file) do
    case File.rename(file, file <> ".corrupt") do
      :ok ->
        Logger.error("Sticky roles file was invalid; moved to #{file}.corrupt")

      {:error, reason} ->
        Logger.error(
          "Sticky roles file was invalid and could not be moved aside (#{inspect(reason)}); refusing to persist over it"
        )

        raise "sticky roles file #{file} is invalid"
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
    directory = Path.dirname(file)

    result =
      with :ok <- File.mkdir_p(directory),
           :ok <- File.write(file <> ".tmp", json),
           :ok <- File.chmod(file <> ".tmp", 0o600),
           :ok <- File.rename(file <> ".tmp", file) do
        :ok
      end

    case result do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not persist sticky roles to #{file}: #{inspect(reason)}")
        :ok
    end
  end
end
