defmodule Kingdombot.Accounts do
  @moduledoc """
  Stores linked third-party accounts keyed by Discord user ID.

  Links are kept in memory and, when `:accounts_file` (or the `:accounts_file`
  application env) is configured, persisted atomically to a JSON file. OAuth
  access and refresh tokens are encrypted with `Kingdombot.Accounts.TokenVault`
  before being written to disk.
  """

  use GenServer

  require Logger

  alias Kingdombot.Accounts.TokenVault

  @type provider :: :spotify | :github
  @type link :: map()

  @providers %{"spotify" => :spotify, "github" => :github}
  @token_keys [:access_token, :refresh_token]

  @link_keys %{
    "account_id" => :account_id,
    "display_name" => :display_name,
    "login" => :login,
    "name" => :name,
    "avatar_url" => :avatar_url,
    "profile_url" => :profile_url,
    "linked_at" => :linked_at,
    "scopes" => :scopes,
    "access_token" => :access_token,
    "refresh_token" => :refresh_token,
    "expires_at" => :expires_at
  }

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :accounts_file))
    GenServer.start_link(__MODULE__, %{file: file}, name: name)
  end

  @doc """
  Returns public link summaries for a Discord user, keyed by provider atom.
  Tokens and refresh credentials are stripped.
  """
  @spec get_links(integer() | String.t(), GenServer.server()) :: %{provider() => map()}
  def get_links(user_id, server \\ __MODULE__) do
    case normalize_user_id(user_id) do
      nil -> %{}
      user_id -> GenServer.call(server, {:get_links, user_id})
    end
  end

  @doc """
  Returns the full stored link for a provider, including OAuth tokens. Only
  internal server-side code should call this.
  """
  @spec get_link(integer() | String.t(), provider(), GenServer.server()) ::
          {:ok, link()} | :error
  def get_link(user_id, provider, server \\ __MODULE__)
      when provider in [:spotify, :github] do
    case normalize_user_id(user_id) do
      nil -> :error
      user_id -> GenServer.call(server, {:get_link, user_id, provider})
    end
  end

  @doc "Stores or replaces a user's link for a provider."
  @spec put_link(integer() | String.t(), provider(), link(), GenServer.server()) :: :ok
  def put_link(user_id, provider, link, server \\ __MODULE__)
      when provider in [:spotify, :github] and is_map(link) do
    case normalize_user_id(user_id) do
      nil -> raise ArgumentError, "invalid Discord user id"
      user_id -> GenServer.call(server, {:put_link, user_id, provider, link})
    end
  end

  @doc "Removes a user's link for a provider. Deleting a missing link is a no-op."
  @spec delete_link(integer() | String.t(), provider(), GenServer.server()) :: :ok
  def delete_link(user_id, provider, server \\ __MODULE__)
      when provider in [:spotify, :github] do
    case normalize_user_id(user_id) do
      nil -> :ok
      user_id -> GenServer.call(server, {:delete_link, user_id, provider})
    end
  end

  @doc "Merges fields into an existing link (used for token refreshes)."
  @spec update_link(integer() | String.t(), provider(), map(), GenServer.server()) ::
          :ok | {:error, :not_found}
  def update_link(user_id, provider, updates, server \\ __MODULE__)
      when provider in [:spotify, :github] and is_map(updates) do
    case normalize_user_id(user_id) do
      nil -> {:error, :not_found}
      user_id -> GenServer.call(server, {:update_link, user_id, provider, updates})
    end
  end

  @doc "Returns the total number of stored provider links."
  @spec count(GenServer.server()) :: non_neg_integer()
  def count(server \\ __MODULE__) do
    GenServer.call(server, :count)
  end

  defp normalize_user_id(id) when is_integer(id) and id > 0, do: Integer.to_string(id)
  defp normalize_user_id(id) when is_binary(id), do: if(String.trim(id) != "", do: id, else: nil)
  defp normalize_user_id(_id), do: nil

  @impl true
  def init(%{file: file}) do
    {:ok, %{file: file, users: load_users(file)}}
  end

  @impl true
  def handle_call({:get_links, user_id}, _from, state) do
    links =
      state.users
      |> Map.get(user_id, %{})
      |> Map.new(fn {provider, link} -> {provider, Map.drop(link, @token_keys)} end)

    {:reply, links, state}
  end

  def handle_call({:get_link, user_id, provider}, _from, state) do
    reply =
      case get_in(state.users, [user_id, provider]) do
        nil -> :error
        link -> {:ok, link}
      end

    {:reply, reply, state}
  end

  def handle_call({:put_link, user_id, provider, link}, _from, state) do
    link =
      link
      |> Map.take(Map.values(@link_keys))
      |> sanitize_link()

    users =
      Map.update(state.users, user_id, %{provider => link}, fn user_links ->
        Map.put(user_links, provider, link)
      end)

    new_state = %{state | users: users}
    persist(new_state)
    {:reply, :ok, new_state}
  end

  def handle_call({:delete_link, user_id, provider}, _from, state) do
    case Map.get(state.users, user_id) do
      nil ->
        {:reply, :ok, state}

      user_links ->
        remaining = Map.delete(user_links, provider)

        if map_size(remaining) == map_size(user_links) do
          {:reply, :ok, state}
        else
          users =
            if map_size(remaining) == 0 do
              Map.delete(state.users, user_id)
            else
              Map.put(state.users, user_id, remaining)
            end

          new_state = %{state | users: users}
          persist(new_state)
          {:reply, :ok, new_state}
        end
    end
  end

  def handle_call({:update_link, user_id, provider, updates}, _from, state) do
    case get_in(state.users, [user_id, provider]) do
      nil ->
        {:reply, {:error, :not_found}, state}

      link ->
        sanitized_updates =
          updates
          |> Map.take(Map.values(@link_keys))
          |> sanitize_link()

        updated_link = Map.merge(link, sanitized_updates)
        users = put_in(state.users, [user_id, provider], updated_link)
        new_state = %{state | users: users}
        persist(new_state)
        {:reply, :ok, new_state}
    end
  end

  def handle_call(:count, _from, state) do
    count =
      state.users
      |> Map.values()
      |> Enum.reduce(0, fn links, acc -> acc + map_size(links) end)

    {:reply, count, state}
  end

  defp sanitize_link(link) do
    Map.new(link, fn
      {key, value} when key in @token_keys and is_binary(value) ->
        {key, value}

      {key, _value} when key in @token_keys ->
        {key, nil}

      {key, value}
      when is_binary(value) or is_integer(value) or is_float(value) or is_boolean(value) ->
        {key, value}

      {key, value} when is_list(value) ->
        if Enum.all?(value, &(is_binary(&1) or is_integer(&1))) do
          {key, value}
        else
          {key, nil}
        end

      {key, _value} ->
        {key, nil}
    end)
  end

  defp load_users(nil), do: %{}

  defp load_users(file) do
    case File.read(file) do
      {:ok, contents} ->
        parse_users(contents, file)

      {:error, :enoent} ->
        %{}

      {:error, reason} ->
        Logger.warning("Could not read linked accounts file #{file}: #{inspect(reason)}")
        %{}
    end
  end

  defp parse_users(contents, file) do
    with {:ok, %{"users" => users}} when is_map(users) <- Jason.decode(contents) do
      Enum.reduce(users, %{}, fn
        {user_id, provider_links}, acc when is_binary(user_id) and is_map(provider_links) ->
          links =
            Enum.reduce(provider_links, %{}, fn
              {provider_name, raw_link}, links_acc
              when is_binary(provider_name) and is_map(raw_link) ->
                with {:ok, provider} <- Map.fetch(@providers, provider_name),
                     {:ok, link} <- decode_link(raw_link) do
                  Map.put(links_acc, provider, link)
                else
                  _ -> links_acc
                end

              _other, links_acc ->
                links_acc
            end)

          if map_size(links) == 0, do: acc, else: Map.put(acc, user_id, links)

        _other, acc ->
          acc
      end)
    else
      _ ->
        # A corrupt file boots with empty state, and the next persist would
        # overwrite it — move the original aside first so the (encrypted)
        # tokens stay recoverable by hand.
        quarantine_corrupt_file(file)
        %{}
    end
  end

  defp quarantine_corrupt_file(file) do
    case File.rename(file, file <> ".corrupt") do
      :ok ->
        Logger.error("Linked accounts file was invalid; moved to #{file}.corrupt")

      {:error, reason} ->
        Logger.error(
          "Linked accounts file was invalid and could not be moved aside (#{inspect(reason)}); refusing to persist over it"
        )

        raise "linked accounts file #{file} is invalid"
    end
  end

  defp decode_link(raw_link) do
    Enum.reduce_while(raw_link, {:ok, %{}}, fn {key, value}, {:ok, acc} ->
      case Map.fetch(@link_keys, key) do
        {:ok, atom_key} when atom_key in @token_keys and is_binary(value) ->
          case TokenVault.decrypt(value) do
            {:ok, token} -> {:cont, {:ok, Map.put(acc, atom_key, token)}}
            :error -> {:halt, :error}
          end

        {:ok, atom_key} when atom_key in @token_keys and is_nil(value) ->
          {:cont, {:ok, acc}}

        {:ok, atom_key} when atom_key in @token_keys ->
          {:halt, :error}

        {:ok, atom_key} ->
          {:cont, {:ok, Map.put(acc, atom_key, value)}}

        :error ->
          # Unknown fields from a newer version are ignored.
          {:cont, {:ok, acc}}
      end
    end)
  end

  defp persist(%{file: nil}), do: :ok

  defp persist(%{file: file, users: users}) do
    result =
      with {:ok, encoded_users} <- encode_users(users),
           json = Jason.encode!(%{"version" => 1, "users" => encoded_users}),
           :ok <- File.mkdir_p(Path.dirname(file)),
           tmp = file <> ".tmp",
           :ok <- File.write(tmp, json),
           :ok <- File.chmod(tmp, 0o600),
           :ok <- File.rename(tmp, file) do
        :ok
      end

    case result do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("Could not persist linked accounts to #{file}: #{inspect(reason)}")
        :ok
    end
  end

  defp encode_users(users) do
    Enum.reduce_while(users, {:ok, %{}}, fn {user_id, provider_links}, {:ok, acc} ->
      case encode_provider_links(provider_links) do
        {:ok, encoded_links} ->
          {:cont, {:ok, Map.put(acc, user_id, encoded_links)}}

        {:error, _reason} = error ->
          {:halt, error}
      end
    end)
  end

  defp encode_provider_links(provider_links) do
    Enum.reduce_while(provider_links, {:ok, %{}}, fn {provider, link}, {:ok, acc} ->
      provider_name =
        Enum.find_value(@providers, fn {name, atom} -> if atom == provider, do: name end)

      case encode_link(link) do
        {:ok, encoded} when is_binary(provider_name) ->
          {:cont, {:ok, Map.put(acc, provider_name, encoded)}}

        {:error, _reason} = error ->
          {:halt, error}

        _other ->
          {:halt, {:error, :unsupported_provider}}
      end
    end)
  end

  defp encode_link(link) do
    Enum.reduce_while(link, {:ok, %{}}, fn {key, value}, {:ok, acc} ->
      key_name =
        Enum.find_value(@link_keys, fn {name, atom} -> if atom == key, do: name end)

      cond do
        is_nil(key_name) ->
          {:cont, {:ok, acc}}

        key in @token_keys and is_binary(value) and value != "" ->
          case TokenVault.encrypt(value) do
            {:ok, encrypted} -> {:cont, {:ok, Map.put(acc, key_name, encrypted)}}
            {:error, _reason} = error -> {:halt, error}
          end

        key in @token_keys and value in [nil, ""] ->
          {:cont, {:ok, Map.put(acc, key_name, nil)}}

        key in @token_keys ->
          {:halt, {:error, :invalid_token}}

        true ->
          {:cont, {:ok, Map.put(acc, key_name, value)}}
      end
    end)
  end
end
