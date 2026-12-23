defmodule Kingdombot.Discord.RoleEnforcer do
  @moduledoc """
  Restores sticky roles when Discord reports a member update or rejoin, and
  reconciles persisted assignments after a gateway READY.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, Quarantine, RoleKeeper}

  @reason "Sticky role enforcement"

  @doc """
  Re-adds any sticky roles missing from `current_role_ids` for the member.
  """
  @spec enforce_member(integer(), integer(), [integer()], keyword()) :: :ok
  def enforce_member(guild_id, user_id, current_role_ids, opts \\ [])
      when is_integer(guild_id) and is_integer(user_id) and is_list(current_role_ids) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))
    keeper = Keyword.get(opts, :keeper, RoleKeeper)

    quarantine_store =
      Keyword.get(opts, :quarantine_store, Kingdombot.Discord.QuarantineStore)

    if Quarantine.quarantined?(guild_id, user_id, store: quarantine_store) do
      # Quarantined members must keep only the quarantine role; restoring
      # sticky roles would fight Quarantine.enforce_member on every update.
      :ok
    else
      Kingdombot.Sentry.span(
        "discord.sticky_roles.enforce",
        %{
          "discord.guild_id" => guild_id,
          "discord.user_id" => user_id,
          "discord.current_role_count" => length(current_role_ids)
        },
        fn ->
          guild_id
          |> RoleKeeper.missing_roles(user_id, current_role_ids, keeper)
          |> Enum.each(fn role_id ->
            case api.add_member_role(guild_id, user_id, role_id, @reason) do
              :ok ->
                handle_enforced(role_id, guild_id, user_id)

              {:ok} ->
                handle_enforced(role_id, guild_id, user_id)

              {:error, reason} ->
                handle_enforce_error(reason, guild_id, role_id, user_id, keeper)
            end
          end)

          :ok
        end
      )
    end
  end

  @doc """
  Reconciles every sticky assignment for a guild after (re)connecting: drops
  assignments for deleted roles and restores roles missing from existing
  members.
  """
  @spec reconcile(integer(), keyword()) :: :ok | :error
  def reconcile(guild_id, opts \\ []) when is_integer(guild_id) do
    Kingdombot.Sentry.span(
      "discord.sticky_roles.reconcile",
      %{"discord.guild_id" => guild_id},
      fn ->
        result = do_reconcile(guild_id, opts)

        Kingdombot.Sentry.count("discord.sticky_roles.reconcile", %{
          guild_id: guild_id,
          outcome: if(result == :ok, do: "success", else: "error")
        })

        result
      end
    )
  end

  defp do_reconcile(guild_id, opts) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))
    keeper = Keyword.get(opts, :keeper, RoleKeeper)

    assignments =
      keeper
      |> RoleKeeper.assignments()
      |> Enum.filter(&(&1.guild_id == guild_id))

    if assignments == [] do
      :ok
    else
      reconcile_assignments(guild_id, assignments, api, keeper)
    end
  end

  defp handle_enforced(role_id, guild_id, user_id) do
    Logger.info("Restored sticky role #{role_id} to user #{user_id} in guild #{guild_id}")

    Kingdombot.Sentry.count("discord.sticky_roles.restored", %{
      guild_id: guild_id,
      role_id: role_id
    })

    :ok
  end

  defp reconcile_assignments(guild_id, assignments, api, keeper) do
    case api.get_roles(guild_id) do
      {:ok, roles} ->
        role_ids = MapSet.new(roles, & &1.id)

        Enum.each(assignments, fn assignment ->
          unless MapSet.member?(role_ids, assignment.role_id) do
            RoleKeeper.unassign(guild_id, assignment.role_id, assignment.user_id, keeper)
          end
        end)

        assignments
        |> Enum.filter(&MapSet.member?(role_ids, &1.role_id))
        |> Enum.each(fn assignment ->
          case api.get_member(guild_id, assignment.user_id) do
            {:ok, member} ->
              enforce_member(guild_id, assignment.user_id, member.roles,
                api: api,
                keeper: keeper
              )

            {:error, _reason} ->
              # Keep the assignment so it is restored if the user rejoins.
              :ok
          end
        end)

        :ok

      {:error, reason} ->
        Logger.warning(
          "Could not reconcile sticky roles for guild #{guild_id}: #{inspect(reason)}"
        )

        :error
    end
  end

  defp handle_enforce_error(reason, guild_id, role_id, user_id, keeper) do
    if unknown_role_error?(reason) do
      Logger.warning(
        "Sticky role #{role_id} no longer exists; removing assignment for guild #{guild_id}"
      )

      Kingdombot.Sentry.count("discord.sticky_roles.removed_assignment", %{
        guild_id: guild_id,
        role_id: role_id
      })

      RoleKeeper.remove_role(guild_id, role_id, keeper)
    else
      Logger.warning(
        "Failed to restore sticky role #{role_id} to user #{user_id} in guild #{guild_id}: #{inspect(reason)}"
      )

      Kingdombot.Sentry.count("discord.sticky_roles.restore_failed", %{
        guild_id: guild_id,
        role_id: role_id
      })
    end
  end

  defp unknown_role_error?(%Nostrum.Error.ApiError{response: response}) do
    error_code(response) in [10_011, "10011"]
  end

  defp unknown_role_error?(_reason), do: false

  defp error_code(%{code: code}), do: code
  defp error_code(%{"code" => code}), do: code
  defp error_code(_response), do: nil
end
