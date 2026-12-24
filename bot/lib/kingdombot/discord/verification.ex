defmodule Kingdombot.Discord.Verification do
  @moduledoc """
  Kick policy for Discord server access.

  Linked Roles grant/remove the Verified and tier roles automatically. This
  module handles the one thing Linked Roles cannot do: removing people who
  joined and never verified. Members who verified once are remembered so a
  later lapsed subscription only removes their roles (they stay in the server
  without channel access) instead of kicking them.

  Production state lives in `VerificationStore` (Neon/Postgres). The Verified
  role ID is hard-coded in `Kingdombot.Discord.ServerLayout`; owners,
  administrators, bots, and members with the configured exempt role are never
  kicked.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, Ids, ServerLayout, VerificationStore}

  import Bitwise

  @administrator_permission 0x8
  @default_grace_seconds 86_400
  @kick_reason "Did not verify an active acw.rest subscription"

  @type summary :: %{
          due: non_neg_integer(),
          kicked: non_neg_integer(),
          verified: non_neg_integer(),
          exempt: non_neg_integer(),
          skipped: non_neg_integer(),
          errors: non_neg_integer()
        }

  @doc "The hard-coded Verified role id (overrideable only by tests)."
  @spec verified_role_id(keyword()) :: integer() | nil
  def verified_role_id(opts \\ []) do
    default = Application.get_env(:kingdombot, :verified_role_id, ServerLayout.verified_role_id())

    opts
    |> Keyword.get(:verified_role_id, default)
    |> normalize_role_id()
  end

  @spec exempt_role_id(keyword()) :: integer() | nil
  def exempt_role_id(opts \\ []) do
    opts
    |> Keyword.get(
      :verification_exempt_role_id,
      Application.get_env(:kingdombot, :verification_exempt_role_id)
    )
    |> normalize_role_id()
  end

  @spec grace_seconds(keyword()) :: non_neg_integer()
  def grace_seconds(opts \\ []) do
    case Keyword.get(
           opts,
           :grace_seconds,
           Application.get_env(
             :kingdombot,
             :verification_kick_grace_seconds,
             @default_grace_seconds
           )
         ) do
      value when is_integer(value) and value >= 0 -> value
      _other -> @default_grace_seconds
    end
  end

  @spec configured?(keyword()) :: boolean()
  def configured?(opts \\ []) do
    is_integer(verified_role_id(opts))
  end

  @doc "Tracks a member who just joined without the Verified role."
  @spec handle_member_add(integer(), integer(), [integer()], keyword()) :: :ok
  def handle_member_add(guild_id, user_id, roles, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) and is_list(roles) do
    if configured?(opts) and not owner?(user_id, opts) do
      if verified_role?(roles, opts) or exempt_role?(roles, opts) do
        VerificationStore.mark_verified(guild_id, user_id, store_opts(opts))
      else
        VerificationStore.mark_pending(guild_id, user_id, store_opts(opts))
      end
    end

    :ok
  end

  @doc "Remembers members who gain the Verified role so a later lapse never kicks them."
  @spec handle_member_update(integer(), integer(), [integer()], keyword()) :: :ok
  def handle_member_update(guild_id, user_id, roles, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) and is_list(roles) do
    if configured?(opts) and verified_role?(roles, opts) do
      store = Keyword.get(opts, :store, VerificationStore)

      case VerificationStore.get(guild_id, user_id, store) do
        %{verified_at: nil} ->
          VerificationStore.mark_verified(guild_id, user_id, store_opts(opts))

        _other ->
          :ok
      end
    end

    :ok
  end

  @doc """
  On gateway READY, records existing unverified members with a grace window
  starting now (so deploying the policy doesn't instantly kick anyone).
  """
  @spec backfill(integer(), keyword()) :: :ok
  def backfill(guild_id, opts \\ []) when is_integer(guild_id) do
    if configured?(opts) do
      api = api(opts)
      store = Keyword.get(opts, :store, VerificationStore)
      now = Keyword.get(opts, :now, DateTime.utc_now())

      case api.list_guild_members(guild_id, 1000) do
        {:ok, members} ->
          Enum.each(members, fn member ->
            user_id = member.user_id

            cond do
              not is_integer(user_id) or user_id <= 0 ->
                :ok

              owner?(user_id, opts) ->
                :ok

              verified_role?(member.roles, opts) or exempt_role?(member.roles, opts) ->
                if VerificationStore.get(guild_id, user_id, store) do
                  VerificationStore.mark_verified(guild_id, user_id, store_opts(opts, now))
                end

              true ->
                if is_nil(VerificationStore.get(guild_id, user_id, store)) do
                  VerificationStore.mark_pending(
                    guild_id,
                    user_id,
                    store_opts(opts, now)
                  )
                end
            end
          end)

          :ok

        {:error, reason} ->
          Logger.warning("Could not backfill unverified members: #{inspect(reason)}")
          :ok
      end
    end

    :ok
  end

  @doc "Kicks pending members whose grace window has elapsed."
  @spec sweep(DateTime.t(), keyword()) :: summary()
  def sweep(now \\ DateTime.utc_now(), opts \\ []) do
    summary = %{due: 0, kicked: 0, verified: 0, exempt: 0, skipped: 0, errors: 0}

    if configured?(opts) do
      case guild_id(opts) do
        {:ok, guild_id} ->
          store = Keyword.get(opts, :store, VerificationStore)
          cutoff = DateTime.add(now, -grace_seconds(opts), :second)
          due = VerificationStore.list_due(guild_id, cutoff, 100, store)

          Enum.reduce(due, %{summary | due: length(due)}, fn record, acc ->
            case process_due(guild_id, record, opts) do
              :kicked -> %{acc | kicked: acc.kicked + 1}
              :verified -> %{acc | verified: acc.verified + 1}
              :exempt -> %{acc | exempt: acc.exempt + 1}
              :skipped -> %{acc | skipped: acc.skipped + 1}
              :error -> %{acc | errors: acc.errors + 1}
            end
          end)

        :error ->
          summary
      end
    else
      summary
    end
  end

  defp process_due(guild_id, record, opts) do
    api = api(opts)
    store = Keyword.get(opts, :store, VerificationStore)
    user_id = record.user_id
    role_id = verified_role_id(opts)

    case api.get_member(guild_id, user_id) do
      {:ok, member} ->
        roles = member.roles || []

        cond do
          role_id in roles ->
            VerificationStore.mark_verified(guild_id, user_id, store_opts(opts))
            :verified

          owner?(user_id, opts) ->
            VerificationStore.mark_verified(guild_id, user_id, store_opts(opts))
            :exempt

          true ->
            case exempt_member?(api, guild_id, roles, opts) do
              :exempt ->
                VerificationStore.mark_verified(guild_id, user_id, store_opts(opts))
                :exempt

              :unknown ->
                # Fail safe: if role permissions cannot be checked, retry next
                # sweep instead of risking a kick of an administrator.
                :error

              :not_exempt ->
                case bot_status(api, user_id) do
                  :bot ->
                    VerificationStore.delete(guild_id, user_id, store)
                    :skipped

                  :unknown ->
                    :error

                  :human ->
                    kick_member(api, guild_id, user_id, store)
                end
            end
        end

      {:error, reason} ->
        if missing_member?(reason) do
          VerificationStore.delete(guild_id, user_id, store)
          :skipped
        else
          Logger.warning(
            "Could not check member #{user_id} in guild #{guild_id} for verification: #{inspect(reason)}"
          )

          :error
        end
    end
  end

  defp kick_member(api, guild_id, user_id, store) do
    # DM is best-effort; a closed DM or missing permission must not stop the kick.
    _ = api.send_dm(user_id, dm_message())

    case api.kick_member(guild_id, user_id, kick_reason()) do
      :ok ->
        VerificationStore.delete(guild_id, user_id, store)
        Logger.info("Kicked unverified member #{user_id} from guild #{guild_id}")
        Kingdombot.Sentry.count("discord.verification.kicked", %{guild_id: guild_id})
        :kicked

      {:ok, _value} ->
        VerificationStore.delete(guild_id, user_id, store)
        :kicked

      {:error, reason} ->
        if missing_member?(reason) do
          VerificationStore.delete(guild_id, user_id, store)
          :skipped
        else
          Logger.warning(
            "Could not kick unverified member #{user_id} from guild #{guild_id}: #{inspect(reason)}"
          )

          :error
        end

      other ->
        Logger.warning(
          "Unexpected kick result for unverified member #{user_id}: #{inspect(other)}"
        )

        :error
    end
  end

  defp exempt_member?(api, guild_id, roles, opts) do
    exempt_role_id = exempt_role_id(opts)

    if is_integer(exempt_role_id) and exempt_role_id in roles do
      :exempt
    else
      administrator?(api, guild_id, roles)
    end
  end

  defp administrator?(api, guild_id, roles) do
    case api.get_roles(guild_id) do
      {:ok, guild_roles} when is_list(guild_roles) ->
        admin? =
          guild_roles
          |> Enum.filter(&(&1.id in roles))
          |> Enum.any?(fn role ->
            is_integer(role.permissions) and (role.permissions &&& @administrator_permission) != 0
          end)

        if admin?, do: :exempt, else: :not_exempt

      _other ->
        :unknown
    end
  end

  defp bot_status(api, user_id) do
    case api.get_user(user_id) do
      {:ok, user} -> if user.bot == true, do: :bot, else: :human
      _other -> :unknown
    end
  end

  defp missing_member?(reason) do
    text = inspect(reason)

    String.contains?(text, "10007") or String.contains?(text, "404") or
      String.contains?(text, "Unknown Member")
  end

  defp verified_role?(roles, opts) do
    role_id = verified_role_id(opts)
    is_integer(role_id) and role_id in roles
  end

  defp exempt_role?(roles, opts) do
    role_id = exempt_role_id(opts)
    is_integer(role_id) and role_id in roles
  end

  defp owner?(user_id, opts) do
    owner =
      Keyword.get(opts, :owner_id, Application.get_env(:kingdombot, :discord_owner_id))

    case owner do
      value when is_integer(value) ->
        value == user_id

      value when is_binary(value) ->
        case parse_id(value) do
          {:ok, id} -> id == user_id
          :error -> false
        end

      _other ->
        false
    end
  end

  defp guild_id(opts) do
    case Keyword.get(opts, :guild_id, Application.get_env(:kingdombot, :discord_guild_id)) do
      value when is_integer(value) and value > 0 ->
        {:ok, value}

      value when is_binary(value) ->
        case parse_id(value) do
          {:ok, id} -> {:ok, id}
          :error -> :error
        end

      _other ->
        :error
    end
  end

  defp parse_id(value) when is_binary(value) do
    case Integer.parse(String.trim(value)) do
      {id, ""} when id > 0 -> {:ok, id}
      _other -> :error
    end
  end

  defp normalize_role_id(value) do
    case Ids.parse(value) do
      {:ok, id} when is_integer(id) and id > 0 -> id
      _other -> nil
    end
  end

  defp api(opts),
    do: Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))

  defp store_opts(opts, now_override \\ nil) do
    now = now_override || Keyword.get(opts, :now, DateTime.utc_now())

    case Keyword.fetch(opts, :store) do
      {:ok, store} -> [store: store, now: now]
      :error -> [now: now]
    end
  end

  defp kick_reason, do: @kick_reason

  defp dm_message do
    "You were removed from the acw.rest Discord server because this Discord account " <>
      "wasn't verified with an active acw.rest subscription. Subscribe and verify at " <>
      "https://verify.acw.rest/?utm_source=discord&utm_medium=unverified_kick, then rejoin at " <>
      "https://l.acw.rest/discord"
  end
end
