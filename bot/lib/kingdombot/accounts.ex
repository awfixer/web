defmodule Kingdombot.Accounts do
  @moduledoc """
  Stores linked third-party accounts keyed by Discord user ID.

  In production (`:accounts_store` = `:postgres`) every read/write goes to the
  shared Neon Postgres `bot_accounts` table, so any Fly Machine can serve a
  slash command or OAuth callback. Local dev/tests can still use the
  in-memory or atomic JSON-file store. OAuth access and refresh tokens are
  encrypted with `Kingdombot.Accounts.TokenVault` before being persisted.
  """

  use GenServer

  require Logger

  alias Kingdombot.Accounts.TokenVault
  alias Kingdombot.Redis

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
    store = resolve_store(opts)
    file = Keyword.get(opts, :file, Application.get_env(:kingdombot, :accounts_file))
    db = Keyword.get(opts, :db, Kingdombot.DB)
    db_server = Keyword.get(opts, :db_server, Kingdombot.DB)
    redis = Keyword.get(opts, :redis, :__app_redis__)
    redis_module = Keyword.get(opts, :redis_module, Redis)
    redis_timeout = Keyword.get(opts, :redis_timeout, 250)
    cache_ttl_seconds = Keyword.get(opts, :cache_ttl_seconds, 300)

    GenServer.start_link(
      __MODULE__,
      %{
        store: store,
        file: file,
        db: db,
        db_server: db_server,
        redis: redis,
        redis_module: redis_module,
        redis_timeout: redis_timeout,
        cache_ttl_seconds: cache_ttl_seconds
      },
      name: name
    )
  end

  defp resolve_redis(%{redis: :__app_redis__}), do: Redis.conn()
  defp resolve_redis(%{redis: redis}), do: redis

  defp resolve_store(opts) do
    cond do
      Keyword.has_key?(opts, :store) ->
        Keyword.fetch!(opts, :store)

      Keyword.has_key?(opts, :file) ->
        if Keyword.get(opts, :file), do: :file, else: :memory

      Application.get_env(:kingdombot, :accounts_store) == :postgres ->
        :postgres

      true ->
        if Application.get_env(:kingdombot, :accounts_file), do: :file, else: :memory
    end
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
  @spec get_link(integer() | String.t(), provider(), GenServer.server(), keyword()) ::
          {:ok, link()} | :error
  def get_link(user_id, provider, server \\ __MODULE__, opts \\ [])
      when provider in [:spotify, :github] and is_list(opts) do
    case normalize_user_id(user_id) do
      nil -> :error
      user_id -> GenServer.call(server, {:get_link, user_id, provider, opts})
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
  def init(%{store: :postgres} = config) do
    {:ok,
     %{
       store: :postgres,
       db: config.db,
       db_server: config.db_server,
       redis: resolve_redis(config),
       redis_module: config.redis_module,
       redis_timeout: config.redis_timeout,
       cache_ttl_seconds: config.cache_ttl_seconds
     }}
  end

  def init(%{store: store, file: file}) do
    {:ok, %{store: store, file: file, users: load_users(file)}}
  end

  @impl true
  def handle_call({:get_links, user_id}, _from, %{store: :postgres} = state) do
    links =
      case db_query(
             state,
             "SELECT provider, link FROM bot_accounts WHERE user_id = $1 ORDER BY provider",
             [user_id]
           ) do
        {:ok, rows} ->
          Enum.reduce(rows, %{}, fn [provider_name, raw_link], acc ->
            with {:ok, provider} <- Map.fetch(@providers, provider_name),
                 {:ok, link} <- decode_stored_link(raw_link) do
              Map.put(acc, provider, Map.drop(link, @token_keys))
            else
              _other -> acc
            end
          end)

        {:error, _reason} ->
          %{}
      end

    {:reply, links, state}
  end

  def handle_call({:get_links, user_id}, _from, state) do
    links =
      state.users
      |> Map.get(user_id, %{})
      |> Map.new(fn {provider, link} -> {provider, Map.drop(link, @token_keys)} end)

    {:reply, links, state}
  end

  def handle_call({:get_link, user_id, provider, opts}, _from, %{store: :postgres} = state) do
    name = provider_name(provider)

    reply =
      if is_binary(name) do
        fresh? = Keyword.get(opts, :fresh, false)
        get_postgres_link(state, user_id, name, fresh?)
      else
        :error
      end

    {:reply, reply, state}
  end

  def handle_call({:get_link, user_id, provider, _opts}, _from, state) do
    reply =
      case get_in(state.users, [user_id, provider]) do
        nil -> :error
        link -> {:ok, link}
      end

    {:reply, reply, state}
  end

  def handle_call({:put_link, user_id, provider, link}, _from, %{store: :postgres} = state) do
    link =
      link
      |> Map.take(Map.values(@link_keys))
      |> sanitize_link()

    case encode_link(link) do
      {:ok, encoded_link} ->
        case db_query(
               state,
               """
               INSERT INTO bot_accounts (user_id, provider, link, updated_at)
               VALUES ($1, $2, $3::jsonb, now())
               ON CONFLICT (user_id, provider)
               DO UPDATE SET link = EXCLUDED.link, updated_at = now()
               """,
               [user_id, provider_name(provider), encoded_link]
             ) do
          {:ok, _result} ->
            invalidate_link_cache(state, user_id, provider_name(provider))
            {:reply, :ok, state}

          {:error, reason} ->
            Logger.warning("Could not persist linked account to Postgres: #{inspect(reason)}")
            {:reply, :ok, state}
        end

      {:error, reason} ->
        Logger.warning("Could not encode linked account: #{inspect(reason)}")
        {:reply, :ok, state}
    end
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

  def handle_call({:delete_link, user_id, provider}, _from, %{store: :postgres} = state) do
    case db_query(
           state,
           "DELETE FROM bot_accounts WHERE user_id = $1 AND provider = $2",
           [user_id, provider_name(provider)]
         ) do
      {:ok, _result} ->
        invalidate_link_cache(state, user_id, provider_name(provider))
        {:reply, :ok, state}

      {:error, reason} ->
        Logger.warning("Could not delete linked account from Postgres: #{inspect(reason)}")
        {:reply, :ok, state}
    end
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

  def handle_call({:update_link, user_id, provider, updates}, _from, %{store: :postgres} = state) do
    sanitized_updates =
      updates
      |> Map.take(Map.values(@link_keys))
      |> sanitize_link()

    with {:ok, encoded_updates} <- encode_link(sanitized_updates),
         {:ok, rows} <-
           db_query(
             state,
             """
             UPDATE bot_accounts
             SET link = link || $3::jsonb, updated_at = now()
             WHERE user_id = $1 AND provider = $2
             RETURNING user_id
             """,
             [user_id, provider_name(provider), encoded_updates]
           ) do
      if rows == [] do
        {:reply, {:error, :not_found}, state}
      else
        invalidate_link_cache(state, user_id, provider_name(provider))
        {:reply, :ok, state}
      end
    else
      {:error, reason} ->
        Logger.warning("Could not update linked account in Postgres: #{inspect(reason)}")
        {:reply, {:error, :not_found}, state}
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

  def handle_call(:count, _from, %{store: :postgres} = state) do
    count =
      case db_query(state, "SELECT count(*) FROM bot_accounts", []) do
        {:ok, [[count]]} when is_integer(count) -> count
        {:ok, [[%Decimal{} = count]]} -> Decimal.to_integer(count)
        _other -> 0
      end

    {:reply, count, state}
  end

  def handle_call(:count, _from, state) do
    count =
      state.users
      |> Map.values()
      |> Enum.reduce(0, fn links, acc -> acc + map_size(links) end)

    {:reply, count, state}
  end

  defp get_postgres_link(state, user_id, provider_name, fresh?) do
    cached = if fresh?, do: :miss, else: cached_postgres_link(state, user_id, provider_name)

    case cached do
      {:ok, raw_link} ->
        case decode_stored_link(raw_link) do
          {:ok, link} -> {:ok, link}
          :error -> fetch_postgres_link(state, user_id, provider_name)
        end

      :miss ->
        fetch_postgres_link(state, user_id, provider_name)
    end
  end

  defp fetch_postgres_link(state, user_id, provider_name) do
    case db_query(
           state,
           "SELECT link FROM bot_accounts WHERE user_id = $1 AND provider = $2",
           [user_id, provider_name]
         ) do
      {:ok, [[raw_link]]} ->
        case decode_stored_link(raw_link) do
          {:ok, link} ->
            cache_postgres_link(state, user_id, provider_name, raw_link)
            {:ok, link}

          :error ->
            :error
        end

      _other ->
        :error
    end
  end

  defp cached_postgres_link(%{redis: nil}, _user_id, _provider_name), do: :miss

  defp cached_postgres_link(state, user_id, provider_name) do
    key = link_cache_key(user_id, provider_name)
    opts = [timeout: state.redis_timeout]

    case state.redis_module.get_json(state.redis, key, opts) do
      {:ok, raw_link} -> {:ok, raw_link}
      :error -> :miss
    end
  end

  defp cache_postgres_link(%{redis: nil}, _user_id, _provider_name, _raw_link), do: :ok

  defp cache_postgres_link(state, user_id, provider_name, raw_link) do
    key = link_cache_key(user_id, provider_name)
    opts = [timeout: state.redis_timeout]

    _ =
      state.redis_module.set_json(
        state.redis,
        key,
        raw_link,
        state.cache_ttl_seconds,
        opts
      )

    :ok
  end

  defp invalidate_link_cache(%{redis: nil}, _user_id, _provider_name), do: :ok

  defp invalidate_link_cache(state, user_id, provider_name) do
    key = link_cache_key(user_id, provider_name)
    _ = state.redis_module.delete(state.redis, key, timeout: state.redis_timeout)
    :ok
  end

  defp link_cache_key(user_id, provider_name) do
    "kingdombot:accounts:#{user_id}:#{provider_name}"
  end

  defp db_query(state, sql, params) do
    case state.db.query(sql, params, server: state.db_server) do
      {:ok, %{rows: rows}} -> {:ok, rows}
      {:ok, rows} when is_list(rows) -> {:ok, rows}
      {:error, reason} -> {:error, reason}
      other -> {:error, other}
    end
  end

  defp provider_name(provider) when is_atom(provider) do
    Enum.find_value(@providers, fn {name, atom} -> if atom == provider, do: name end)
  end

  defp decode_stored_link(raw_link) when is_map(raw_link) do
    decode_link(raw_link)
  end

  defp decode_stored_link(raw_link) when is_binary(raw_link) do
    case Jason.decode(raw_link) do
      {:ok, decoded} when is_map(decoded) -> decode_link(decoded)
      _other -> :error
    end
  end

  defp decode_stored_link(_other), do: :error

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
        quarantine_or_block(file)
        %{}
    end
  end

  defp quarantine_or_block(file) do
    case Kingdombot.Persistence.quarantine_corrupt(file) do
      :quarantined -> :ok
      # Fail fast: the file may be unreadable/unwritable and empty state must
      # not silently replace it.
      :blocked -> raise "linked accounts file #{file} is invalid"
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
    with {:ok, encoded_users} <- encode_users(users),
         json = Jason.encode!(%{"version" => 1, "users" => encoded_users}) do
      case Kingdombot.Persistence.write(file, json) do
        :ok ->
          :ok

        {:error, reason} ->
          Logger.warning("Could not persist linked accounts to #{file}: #{inspect(reason)}")
          :ok
      end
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
