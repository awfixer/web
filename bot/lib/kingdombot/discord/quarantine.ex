defmodule Kingdombot.Discord.Quarantine do
  @moduledoc """
  Role-based member quarantining for effective moderation.

  Quarantining a member saves their current roles, replaces them with the
  bot-managed no-permission quarantine role (configured through
  `QUARANTINE_ROLE_ID`), denies that role access/interaction permissions in
  every guild channel (hiding and locking them out), optionally applies a
  timeout, and records the member in `QuarantineStore` so any Fly Machine can
  enforce or release the quarantine. Releasing restores the saved roles that
  still exist and removes the timeout.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, Ids, ModerationLog, Permissions, QuarantineStore}

  @reason "Quarantined by Kingdombot"
  @default_role_name "Quarantined"

  # Permissions denied to the quarantine role on every channel: they can no
  # longer see channels, send messages/reactions, create threads, connect or
  # speak in voice, use commands/apps, or send polls/voice messages.
  @deny_permission_keys [
    "VIEW_CHANNEL",
    "SEND_MESSAGES",
    "SEND_MESSAGES_IN_THREADS",
    "SEND_TTS_MESSAGES",
    "ADD_REACTIONS",
    "ATTACH_FILES",
    "EMBED_LINKS",
    "CREATE_PUBLIC_THREADS",
    "CREATE_PRIVATE_THREADS",
    "USE_APPLICATION_COMMANDS",
    "CONNECT",
    "SPEAK",
    "STREAM",
    "USE_VAD",
    "USE_SOUNDBOARD",
    "USE_EXTERNAL_SOUNDS",
    "SEND_VOICE_MESSAGES",
    "SEND_POLLS",
    "REQUEST_TO_SPEAK",
    "USE_EMBEDDED_ACTIVITIES"
  ]

  @type result :: {:ok, QuarantineStore.entry()} | {:error, term()}

  @doc """
  The permission bitmask denied to quarantined members on every guild channel.
  """
  @spec deny_mask() :: non_neg_integer()
  def deny_mask, do: Permissions.keys_mask(@deny_permission_keys)

  @doc """
  Ensures the bot-managed quarantine role exists, is zero-permission, and is
  denied all interaction permissions across every guild channel.

  This is called on gateway READY/reconcile so the configured role stays
  enforced across the whole server, including after manual role edits.
  """
  @spec ensure_enforced(integer(), keyword()) :: :ok
  def ensure_enforced(guild_id, opts \\ []) when is_integer(guild_id) do
    if configured_role_id(opts) do
      api = api(opts)

      case ensure_quarantine_role(api, guild_id, opts) do
        {:ok, role_id} ->
          maybe_lock_channels(api, guild_id, role_id, opts)
          :ok

        {:error, reason} ->
          Logger.warning(
            "Could not enforce configured quarantine role in guild #{guild_id}: #{inspect(reason)}"
          )

          :ok
      end
    else
      :ok
    end
  end

  @doc """
  Applies the quarantine role's deny overwrite to one guild channel (used for
  newly created channels so quarantine covers the entire server).
  """
  @spec lock_channel(integer(), integer(), keyword()) :: :ok
  def lock_channel(guild_id, channel_id, opts \\ [])
      when is_integer(guild_id) and is_integer(channel_id) do
    case configured_role_id(opts) do
      nil ->
        :ok

      role_id ->
        api = api(opts)
        mask = Integer.to_string(deny_mask())

        case api.edit_channel_permissions(
               channel_id,
               role_id,
               %{type: 0, allow: "0", deny: mask},
               reason(opts)
             ) do
          :ok ->
            :ok

          {:error, lock_reason} ->
            Logger.warning(
              "Could not lock new channel #{channel_id} for quarantine role #{role_id}: #{inspect(lock_reason)}"
            )

            :ok

          _other ->
            :ok
        end
    end
  end

  @doc """
  Quarantines a guild member.

  Options:
    * `:reason` - audit log reason (defaults to `"Quarantined by Kingdombot"`)
    * `:quarantine_role_id` - use an existing dedicated role instead of the configured `QUARANTINE_ROLE_ID`
    * `:role_name` - name of the quarantine role to find/create when no role ID is configured (default `"Quarantined"`)
    * `:duration_seconds` / `:timeout_seconds` - optional timeout applied in addition to the role
    * `:lock_channels` - deny channel access for the quarantine role (default `true`)
    * `:api` - Discord API module (tests)
    * `:store` - `QuarantineStore` server name (tests)
  """
  @spec quarantine(integer(), integer(), keyword()) :: result()
  def quarantine(guild_id, user_id, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) do
    api = api(opts)
    store = store(opts)

    Kingdombot.Sentry.span(
      "discord.quarantine.apply",
      %{"discord.guild_id" => guild_id, "discord.user_id" => user_id},
      fn ->
        with nil <- QuarantineStore.get(guild_id, user_id, store),
             {:ok, member} <- api.get_member(guild_id, user_id),
             {:ok, role_id} <- ensure_quarantine_role(api, guild_id, opts),
             :ok <- replace_member_roles(api, guild_id, user_id, role_id, opts) do
          now = Keyword.get(opts, :now, DateTime.utc_now())

          record = %{
            guild_id: guild_id,
            user_id: user_id,
            previous_roles: previous_roles(member, guild_id, role_id),
            quarantine_role_id: role_id,
            reason: reason(opts),
            quarantined_at: now
          }

          :ok = QuarantineStore.put(record, store)

          maybe_lock_channels(api, guild_id, role_id, opts)
          maybe_timeout(api, guild_id, user_id, opts)

          unless Keyword.get(opts, :log, true) == false do
            ModerationLog.quarantine_applied(
              record,
              opts
              |> Keyword.put(:api, api)
              |> Keyword.put(:reason, record.reason)
            )
          end

          Logger.info("Quarantined user #{user_id} in guild #{guild_id} with role #{role_id}")

          Kingdombot.Sentry.count("discord.quarantine.applied", %{guild_id: guild_id})

          {:ok, record}
        else
          %{} = _existing -> {:error, :already_quarantined}
          {:error, _reason} = error -> error
          other -> {:error, other}
        end
      end
    )
  end

  @doc """
  Releases a member from quarantine, restoring saved roles that still exist
  and clearing any timeout.

  Options: `:reason`, `:clear_timeout` (default `true`), `:api`, `:store`.
  """
  @spec release(integer(), integer(), keyword()) :: result()
  def release(guild_id, user_id, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) do
    api = api(opts)
    store = store(opts)

    case QuarantineStore.get(guild_id, user_id, store) do
      nil ->
        {:error, :not_quarantined}

      record ->
        restored_roles = existing_previous_roles(api, guild_id, record, opts)
        release_reason = Keyword.get(opts, :reason, "Quarantine released by Kingdombot")

        case normalize_api_result(
               api.modify_member(
                 guild_id,
                 user_id,
                 %{roles: restored_roles},
                 release_reason
               )
             ) do
          :ok ->
            if Keyword.get(opts, :clear_timeout, true) do
              _ = api.remove_timeout(guild_id, user_id, release_reason)
            end

            :ok = QuarantineStore.delete(guild_id, user_id, store)
            released_record = %{record | previous_roles: restored_roles}

            unless Keyword.get(opts, :log, true) == false do
              ModerationLog.quarantine_released(
                released_record,
                opts
                |> Keyword.put(:api, api)
                |> Keyword.put(:reason, release_reason)
              )
            end

            Logger.info("Released quarantine for user #{user_id} in guild #{guild_id}")

            Kingdombot.Sentry.count("discord.quarantine.released", %{guild_id: guild_id})

            {:ok, released_record}

          {:error, _reason} = error ->
            error
        end
    end
  end

  @doc "Alias for `release/3`."
  @spec unquarantine(integer(), integer(), keyword()) :: result()
  def unquarantine(guild_id, user_id, opts \\ []), do: release(guild_id, user_id, opts)

  @doc "Returns the quarantine record for a member, or `nil`."
  @spec get(integer(), integer(), keyword()) :: QuarantineStore.entry() | nil
  def get(guild_id, user_id, opts \\ []) do
    QuarantineStore.get(guild_id, user_id, store(opts))
  end

  @doc "Lists active quarantines for a guild."
  @spec list(integer(), keyword()) :: [QuarantineStore.entry()]
  def list(guild_id, opts \\ []) do
    QuarantineStore.list(guild_id, store(opts))
  end

  @doc "Returns true when the member is currently quarantined."
  @spec quarantined?(integer(), integer(), keyword()) :: boolean()
  def quarantined?(guild_id, user_id, opts \\ []) do
    get(guild_id, user_id, opts) != nil
  end

  @doc """
  Re-applies the quarantine role when a member update/rejoin shows extra
  roles. Safe to call for every member event; does nothing if not quarantined.
  """
  @spec enforce_member(integer(), integer(), [integer()], keyword()) :: :ok
  def enforce_member(guild_id, user_id, current_role_ids, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) and is_list(current_role_ids) do
    api = api(opts)
    store = store(opts)

    case QuarantineStore.get(guild_id, user_id, store) do
      nil ->
        :ok

      %{quarantine_role_id: role_id} ->
        current = current_role_ids |> Ids.parse_list() |> Enum.uniq() |> Enum.sort()

        if current == [role_id] do
          :ok
        else
          case normalize_api_result(
                 api.modify_member(
                   guild_id,
                   user_id,
                   %{roles: [role_id]},
                   "Quarantine role enforcement"
                 )
               ) do
            :ok ->
              :ok

            {:error, reason} ->
              Logger.warning(
                "Failed to enforce quarantine for user #{user_id} in guild #{guild_id}: #{inspect(reason)}"
              )

              :ok
          end
        end
    end
  end

  @doc """
  Reconciles active quarantines for a guild after READY or failover.
  """
  @spec reconcile(integer(), keyword()) :: :ok
  def reconcile(guild_id, opts \\ []) when is_integer(guild_id) do
    api = api(opts)
    store = store(opts)

    ensure_enforced(guild_id, opts)

    guild_id
    |> QuarantineStore.list(store)
    |> Enum.each(fn record ->
      case api.get_member(guild_id, record.user_id) do
        {:ok, member} ->
          enforce_member(guild_id, record.user_id, Map.get(member, :roles) || [], opts)

        {:error, _reason} ->
          # Keep the record so a rejoin is enforced by GUILD_MEMBER_ADD.
          :ok
      end
    end)

    :ok
  end

  defp ensure_quarantine_role(api, guild_id, opts) do
    requested_id = configured_role_id(opts)

    case api.get_roles(guild_id) do
      {:ok, roles} when is_list(roles) ->
        cond do
          is_integer(requested_id) or is_binary(requested_id) ->
            with {:ok, role_id} <- find_role_by_id(roles, requested_id),
                 :ok <- ensure_role_zero_permissions(api, guild_id, roles, role_id, opts) do
              {:ok, role_id}
            end

          true ->
            find_or_create_role(api, guild_id, roles, opts)
        end

      {:error, _reason} = error ->
        error

      other ->
        {:error, other}
    end
  end

  defp configured_role_id(opts) do
    Keyword.get(opts, :quarantine_role_id) ||
      Application.get_env(:kingdombot, :quarantine_role_id)
  end

  defp find_role_by_id(roles, requested_id) do
    with {:ok, id} <- Ids.parse(requested_id),
         %{} = _role <- Enum.find(roles, &(Map.get(&1, :id) == id)) do
      {:ok, id}
    else
      _other -> {:error, :quarantine_role_not_found}
    end
  end

  defp ensure_role_zero_permissions(api, guild_id, roles, role_id, opts) do
    role = Enum.find(roles, &(Map.get(&1, :id) == role_id))

    cond do
      is_nil(role) ->
        {:error, :quarantine_role_not_found}

      Map.get(role, :managed) == true ->
        {:error, :quarantine_role_is_managed}

      permissions_value(role) == 0 and Map.get(role, :mentionable) != true ->
        :ok

      true ->
        case normalize_api_result(
               api.modify_role(
                 guild_id,
                 role_id,
                 %{permissions: "0", mentionable: false},
                 reason(opts)
               )
             ) do
          :ok -> :ok
          {:error, _reason} = error -> error
        end
    end
  end

  defp permissions_value(role) do
    case Map.get(role, :permissions) do
      value when is_integer(value) ->
        value

      value when is_binary(value) ->
        case Integer.parse(value) do
          {integer, _rest} -> integer
          :error -> 0
        end

      _other ->
        0
    end
  end

  defp find_or_create_role(api, guild_id, roles, opts) do
    name = Keyword.get(opts, :role_name, @default_role_name)
    existing = find_role_by_name(roles, name, guild_id)

    if existing do
      role_id = Map.get(existing, :id)

      with :ok <- ensure_role_zero_permissions(api, guild_id, roles, role_id, opts) do
        {:ok, role_id}
      end
    else
      options = %{
        name: name,
        permissions: "0",
        colors: %{primary_color: 0, secondary_color: nil, tertiary_color: nil},
        hoist: true,
        mentionable: false
      }

      case api.create_role(guild_id, options, "Quarantine role created by Kingdombot") do
        {:ok, role} when is_map(role) ->
          case Ids.parse(Map.get(role, :id)) do
            {:ok, id} -> {:ok, id}
            :error -> {:error, :invalid_quarantine_role}
          end

        {:error, _reason} = error ->
          error

        other ->
          {:error, other}
      end
    end
  end

  defp find_role_by_name(roles, name, guild_id) do
    downcased = name |> String.trim() |> String.downcase()

    Enum.find(roles, fn role ->
      role_name = Map.get(role, :name, "")
      role_id = Map.get(role, :id)

      is_binary(role_name) and String.downcase(String.trim(role_name)) == downcased and
        role_id != guild_id and Map.get(role, :managed) != true
    end)
  end

  defp replace_member_roles(api, guild_id, user_id, role_id, opts) do
    case normalize_api_result(
           api.modify_member(
             guild_id,
             user_id,
             %{roles: [role_id]},
             reason(opts)
           )
         ) do
      :ok -> :ok
      {:error, _reason} = error -> error
    end
  end

  defp previous_roles(member, guild_id, quarantine_role_id) do
    member
    |> Map.get(:roles, [])
    |> Ids.parse_list()
    |> Enum.reject(&(&1 in [guild_id, quarantine_role_id]))
    |> Enum.uniq()
    |> Enum.sort()
  end

  defp existing_previous_roles(api, guild_id, record, opts) do
    case api.get_roles(guild_id) do
      {:ok, roles} when is_list(roles) ->
        valid_ids = MapSet.new(roles, &Map.get(&1, :id))

        record.previous_roles
        |> Enum.filter(fn role_id ->
          role_id != guild_id and role_id != record.quarantine_role_id and
            MapSet.member?(valid_ids, role_id)
        end)

      _other ->
        _ = opts

        record.previous_roles
        |> Enum.reject(&(&1 == record.quarantine_role_id))
    end
  end

  defp maybe_lock_channels(api, guild_id, role_id, opts) do
    if Keyword.get(opts, :lock_channels, true) do
      case api.get_guild_channels(guild_id) do
        {:ok, channels} when is_list(channels) ->
          mask = Integer.to_string(deny_mask())
          reason = reason(opts)

          Enum.each(channels, fn channel ->
            case channel_parts(channel) do
              {channel_id, _type} when is_integer(channel_id) ->
                case api.edit_channel_permissions(
                       channel_id,
                       role_id,
                       %{type: 0, allow: "0", deny: mask},
                       reason
                     ) do
                  :ok ->
                    :ok

                  {:error, channel_reason} ->
                    Logger.warning(
                      "Could not lock channel #{channel_id} for quarantine role #{role_id}: #{inspect(channel_reason)}"
                    )

                  _other ->
                    :ok
                end

              _other ->
                :ok
            end
          end)

        {:error, lock_reason} ->
          Logger.warning(
            "Could not load guild channels to lock quarantine role #{role_id}: #{inspect(lock_reason)}"
          )

        _other ->
          :ok
      end
    end

    :ok
  end

  defp maybe_timeout(api, guild_id, user_id, opts) do
    duration =
      Keyword.get(opts, :duration_seconds) || Keyword.get(opts, :timeout_seconds)

    if is_integer(duration) and duration > 0 do
      case normalize_api_result(api.timeout_member(guild_id, user_id, duration, reason(opts))) do
        :ok ->
          :ok

        {:error, timeout_reason} ->
          Logger.warning(
            "Could not apply timeout to quarantined user #{user_id} in guild #{guild_id}: #{inspect(timeout_reason)}"
          )
      end
    end

    :ok
  end

  defp channel_parts(%{id: id, type: type}), do: {id, type}
  defp channel_parts(map) when is_map(map), do: {Map.get(map, "id"), Map.get(map, "type")}
  defp channel_parts(_channel), do: {nil, nil}

  defp normalize_api_result(:ok), do: :ok
  defp normalize_api_result({:ok}), do: :ok
  defp normalize_api_result({:ok, _value}), do: :ok
  defp normalize_api_result({:error, _reason} = error), do: error
  defp normalize_api_result(other), do: {:error, other}

  defp reason(opts), do: Keyword.get(opts, :reason, @reason)

  defp api(opts),
    do: Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

  defp store(opts), do: Keyword.get(opts, :store, QuarantineStore)
end
