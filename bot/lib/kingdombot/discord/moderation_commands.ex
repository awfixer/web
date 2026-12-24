defmodule Kingdombot.Discord.ModerationCommands do
  @moduledoc """
  Moderator-facing slash commands for auto-moderation and member quarantine.

  Commands are guild-only and require the appropriate Discord permissions
  (verified from the interaction member permissions when present, plus the
  server owner fallback). `/quarantine`, `/unquarantine`, `/timeout`, and
  `/automod` all return ephemeral summaries.
  """

  import Bitwise

  alias Kingdombot.Discord.{AutoModeration, Ids, ModerationLog, Owner, Quarantine}

  @moderate_members_bit 1 <<< 40
  @manage_guild_bit 1 <<< 5
  @administrator_bit 1 <<< 3

  @type result :: {:ephemeral, String.t()}

  @quarantine_options [
    %{
      name: "user",
      description: "The member to quarantine.",
      type: 6,
      required: true
    },
    %{
      name: "duration_minutes",
      description: "Optional timeout in minutes (1-40320; max 28 days).",
      type: 4,
      required: false,
      min_value: 1,
      max_value: 40_320
    },
    %{
      name: "reason",
      description: "Audit log reason for the quarantine.",
      type: 3,
      required: false,
      max_length: 500
    }
  ]

  @unquarantine_options [
    %{
      name: "user",
      description: "The member to release from quarantine.",
      type: 6,
      required: true
    },
    %{
      name: "reason",
      description: "Audit log reason for releasing the quarantine.",
      type: 3,
      required: false,
      max_length: 500
    }
  ]

  @timeout_options [
    %{
      name: "user",
      description: "The member to time out.",
      type: 6,
      required: true
    },
    %{
      name: "duration_minutes",
      description: "Timeout length in minutes (1-40320; max 28 days).",
      type: 4,
      required: true,
      min_value: 1,
      max_value: 40_320
    },
    %{
      name: "reason",
      description: "Audit log reason for the timeout.",
      type: 3,
      required: false,
      max_length: 500
    }
  ]

  @automod_options [
    %{
      name: "action",
      description: "What to do with auto-moderation rules.",
      type: 3,
      required: true,
      choices: [
        %{name: "List rules", value: "list"},
        %{name: "Apply recommended rules", value: "apply"},
        %{name: "Enable rule", value: "enable"},
        %{name: "Disable rule", value: "disable"},
        %{name: "Delete rule", value: "delete"}
      ]
    },
    %{
      name: "rule_id",
      description: "Rule ID for enable/disable/delete.",
      type: 3,
      required: false,
      max_length: 32
    },
    %{
      name: "alert_channel",
      description: "Optional log channel for SEND_ALERT_MESSAGE when applying rules.",
      type: 7,
      required: false,
      channel_types: [0, 5]
    }
  ]

  @doc "Discord application command option definitions for moderation commands."
  @spec options(String.t()) :: [map()]
  def options("quarantine"), do: @quarantine_options
  def options("unquarantine"), do: @unquarantine_options
  def options("timeout"), do: @timeout_options
  def options("automod"), do: @automod_options
  def options(_), do: []

  @doc """
  Handles a moderation slash command and returns an ephemeral response.
  """
  @spec handle(String.t(), map() | struct(), keyword()) :: result()
  def handle(command, interaction, opts \\ [])
      when command in ["quarantine", "unquarantine", "timeout", "automod"] do
    required_mask = required_permission(command)

    cond do
      not authorized?(interaction, required_mask) ->
        {:ephemeral, "`[denied]` You need the required Discord permission to use this command."}

      true ->
        do_handle(command, interaction, opts)
    end
  end

  defp do_handle("quarantine", interaction, opts) do
    with {:ok, guild_id} <- guild_id(interaction),
         {:ok, user_id} <- user_option(interaction),
         :ok <- validate_not_self(interaction, user_id) do
      reason = string_option(interaction, "reason") || "Quarantined by a moderator"
      duration = duration_seconds(interaction)
      actor_id = Owner.interaction_user_id(interaction)

      quarantine_opts =
        opts
        |> Keyword.put(:reason, reason)
        |> Keyword.put(:moderator_id, actor_id)
        |> maybe_put_duration(duration)

      case Quarantine.quarantine(guild_id, user_id, quarantine_opts) do
        {:ok, record} ->
          duration_text =
            if duration,
              do: " and timed out for #{div(duration, 60)} minute(s)",
              else: ""

          {:ephemeral,
           "`[quarantine]` Quarantined <@#{user_id}> (`#{user_id}`)#{duration_text}. Saved #{length(record.previous_roles)} role(s) for release."}

        {:error, :already_quarantined} ->
          {:ephemeral, "`[quarantine]` <@#{user_id}> is already quarantined."}

        {:error, reason} ->
          {:ephemeral, "`[quarantine]` Failed: #{format_error(reason)}"}
      end
    else
      :error -> {:ephemeral, "`[quarantine]` Provide a valid user ID."}
    end
  end

  defp do_handle("unquarantine", interaction, opts) do
    with {:ok, guild_id} <- guild_id(interaction),
         {:ok, user_id} <- user_option(interaction) do
      reason = string_option(interaction, "reason") || "Quarantine released by a moderator"
      actor_id = Owner.interaction_user_id(interaction)
      opts = opts |> Keyword.put(:reason, reason) |> Keyword.put(:moderator_id, actor_id)

      case Quarantine.release(guild_id, user_id, opts) do
        {:ok, record} ->
          {:ephemeral,
           "`[unquarantine]` Released <@#{user_id}> (`#{user_id}`) and restored #{length(record.previous_roles)} role(s)."}

        {:error, :not_quarantined} ->
          {:ephemeral, "`[unquarantine]` <@#{user_id}> is not quarantined."}

        {:error, reason} ->
          {:ephemeral, "`[unquarantine]` Failed: #{format_error(reason)}"}
      end
    else
      :error -> {:ephemeral, "`[unquarantine]` Provide a valid user ID."}
    end
  end

  defp do_handle("timeout", interaction, opts) do
    with {:ok, guild_id} <- guild_id(interaction),
         {:ok, user_id} <- user_option(interaction),
         :ok <- validate_not_self(interaction, user_id),
         {:ok, seconds} <- required_duration_seconds(interaction) do
      api =
        Keyword.get(
          opts,
          :api,
          Application.get_env(:kingdombot, :discord_api, Kingdombot.Discord.DiscordApi)
        )

      reason = string_option(interaction, "reason") || "Timed out by a moderator"
      actor_id = Owner.interaction_user_id(interaction)

      case api.timeout_member(guild_id, user_id, seconds, reason) do
        {:ok, _member} ->
          maybe_log_timeout(api, user_id, seconds, reason, actor_id, opts)

          {:ephemeral,
           "`[timeout]` Timed out <@#{user_id}> (`#{user_id}`) for #{div(seconds, 60)} minute(s)."}

        :ok ->
          maybe_log_timeout(api, user_id, seconds, reason, actor_id, opts)

          {:ephemeral,
           "`[timeout]` Timed out <@#{user_id}> (`#{user_id}`) for #{div(seconds, 60)} minute(s)."}

        {:error, reason} ->
          {:ephemeral, "`[timeout]` Failed: #{format_error(reason)}"}
      end
    else
      :error -> {:ephemeral, "`[timeout]` Provide a valid user and duration (1-40320 minutes)."}
    end
  end

  defp do_handle("automod", interaction, opts) do
    with {:ok, guild_id} <- guild_id(interaction) do
      action = string_option(interaction, "action")
      rule_id = parse_rule_id(string_option(interaction, "rule_id"))

      case action do
        "list" ->
          automod_list(guild_id, opts)

        "apply" ->
          alert_channel_id =
            case option(interaction, "alert_channel") do
              nil -> nil
              value -> parse_id(value)
            end

          apply_opts =
            opts
            |> Keyword.put(:api, api(opts))
            |> maybe_put(:alert_channel_id, alert_channel_id)

          case AutoModeration.ensure_recommended_rules(guild_id, apply_opts) do
            {:ok, %{created: created, updated: updated}} ->
              {:ephemeral,
               "`[automod]` Applied recommended rules: #{length(created)} created, #{length(updated)} updated."}

            {:error, reason} ->
              {:ephemeral, "`[automod]` Failed: #{format_error(reason)}"}
          end

        requested when requested in ["enable", "disable", "delete"] ->
          if is_integer(rule_id) do
            automod_rule_action(requested, guild_id, rule_id, opts)
          else
            {:ephemeral, "`[automod]` Provide a numeric `rule_id` for #{requested}."}
          end

        _other ->
          {:ephemeral, "`[automod]` Choose list, apply, enable, disable, or delete."}
      end
    else
      :error -> {:ephemeral, "`[automod]` This command can only be used in a server."}
    end
  end

  defp maybe_log_timeout(api, user_id, seconds, reason, actor_id, opts) do
    unless Keyword.get(opts, :log, true) == false do
      ModerationLog.timeout_applied(user_id, seconds, reason,
        api: api,
        moderator_id: actor_id
      )
    end
  end

  defp automod_list(guild_id, opts) do
    case AutoModeration.rules(guild_id, api: api(opts)) do
      {:ok, []} ->
        {:ephemeral, "`[automod]` No auto-moderation rules are configured."}

      {:ok, rules} ->
        lines =
          Enum.map(rules, fn rule ->
            state = if Map.get(rule, :enabled), do: "enabled", else: "disabled"

            "• **#{Map.get(rule, :name)}** (`#{Map.get(rule, :id)}`) — #{state}, trigger #{Map.get(rule, :trigger_type)}, actions #{action_types(rule)}"
          end)

        {:ephemeral, "`[automod]` #{length(rules)} rule(s):\n" <> Enum.join(lines, "\n")}

      {:error, reason} ->
        {:ephemeral, "`[automod]` Failed: #{format_error(reason)}"}
    end
  end

  defp automod_rule_action("enable", guild_id, rule_id, opts) do
    case AutoModeration.enable_rule(guild_id, rule_id, opts) do
      {:ok, rule} ->
        {:ephemeral, "`[automod]` Enabled **#{Map.get(rule, :name)}** (`#{rule_id}`)."}

      {:error, reason} ->
        {:ephemeral, "`[automod]` Failed: #{format_error(reason)}"}
    end
  end

  defp automod_rule_action("disable", guild_id, rule_id, opts) do
    case AutoModeration.disable_rule(guild_id, rule_id, opts) do
      {:ok, rule} ->
        {:ephemeral, "`[automod]` Disabled **#{Map.get(rule, :name)}** (`#{rule_id}`)."}

      {:error, reason} ->
        {:ephemeral, "`[automod]` Failed: #{format_error(reason)}"}
    end
  end

  defp automod_rule_action("delete", guild_id, rule_id, opts) do
    case AutoModeration.delete_rule(guild_id, rule_id, opts) do
      :ok -> {:ephemeral, "`[automod]` Deleted rule `#{rule_id}`."}
      {:error, reason} -> {:ephemeral, "`[automod]` Failed: #{format_error(reason)}"}
    end
  end

  defp action_types(rule) do
    rule
    |> Map.get(:actions, [])
    |> Enum.map(fn
      %{type: type} -> type
      %{"type" => type} -> type
      _other -> "?"
    end)
    |> Enum.join(",")
  end

  @doc "Returns the permission bitmask required for a moderation command."
  @spec required_permission(String.t()) :: non_neg_integer()
  def required_permission("automod"), do: @manage_guild_bit
  def required_permission(_command), do: @moderate_members_bit

  @doc """
  Returns true when the invoking member is the configured owner or the
  interaction carries a permissions bitfield granting `required_mask`.
  """
  @spec authorized?(map() | struct(), non_neg_integer()) :: boolean()
  def authorized?(interaction, required_mask) do
    cond do
      Owner.owner?(interaction) ->
        true

      true ->
        case member_permissions(interaction) do
          nil ->
            false

          permissions ->
            (permissions &&& required_mask) != 0 or (permissions &&& @administrator_bit) != 0
        end
    end
  end

  defp member_permissions(%{"member" => %{"permissions" => permissions}}),
    do: parse_id(permissions)

  defp member_permissions(%{member: %{permissions: permissions}}),
    do: parse_id(permissions)

  defp member_permissions(_interaction), do: nil

  defp guild_id(%{"guild_id" => id}), do: parse_guild(id)
  defp guild_id(%{guild_id: id}), do: parse_guild(id)
  defp guild_id(_interaction), do: :error

  defp parse_guild(id) do
    case Ids.parse(id) do
      {:ok, guild_id} when is_integer(guild_id) -> {:ok, guild_id}
      :error -> :error
    end
  end

  defp validate_not_self(interaction, user_id) do
    case Owner.interaction_user_id(interaction) do
      ^user_id -> :error
      _other -> :ok
    end
  end

  defp user_option(interaction) do
    with value when not is_nil(value) <- option(interaction, "user"),
         id when is_integer(id) <- parse_id(value) do
      {:ok, id}
    else
      _other -> :error
    end
  end

  defp parse_rule_id(value) when is_binary(value) or is_integer(value) do
    case Ids.parse(value) do
      {:ok, id} -> id
      :error -> nil
    end
  end

  defp parse_rule_id(_value), do: nil

  defp parse_id(value) do
    case Ids.parse(value) do
      {:ok, id} -> id
      :error -> nil
    end
  end

  defp string_option(interaction, name) do
    case option(interaction, name) do
      value when is_binary(value) and value != "" -> value
      _other -> nil
    end
  end

  defp duration_seconds(interaction) do
    case option(interaction, "duration_minutes") do
      value when is_integer(value) and value > 0 and value <= 40_320 -> value * 60
      _other -> nil
    end
  end

  defp required_duration_seconds(interaction) do
    case duration_seconds(interaction) do
      seconds when is_integer(seconds) -> {:ok, seconds}
      _other -> :error
    end
  end

  defp option(interaction, name) do
    interaction
    |> options_map()
    |> Map.get(name)
  end

  defp options_map(%{"data" => %{"options" => options}}) when is_list(options) do
    Map.new(options, fn option ->
      {Map.get(option, "name"), Map.get(option, "value")}
    end)
  end

  defp options_map(%{data: %{options: options}}) when is_list(options) do
    Map.new(options, fn option ->
      {Map.get(option, :name), Map.get(option, :value)}
    end)
  end

  defp options_map(%{data: %{"options" => options}}) when is_list(options) do
    Map.new(options, fn option ->
      {Map.get(option, "name"), Map.get(option, "value")}
    end)
  end

  defp options_map(_interaction), do: %{}

  defp format_error(%{status_code: status, response: response}) do
    "Discord returned HTTP #{status} (#{inspect(response)})"
  end

  defp format_error(%{response: response}) when is_binary(response), do: response
  defp format_error(reason), do: inspect(reason)

  defp api(opts),
    do:
      Keyword.get(
        opts,
        :api,
        Application.get_env(:kingdombot, :discord_api, Kingdombot.Discord.DiscordApi)
      )

  defp maybe_put(keyword, _key, nil), do: keyword
  defp maybe_put(keyword, key, value), do: Keyword.put(keyword, key, value)

  defp maybe_put_duration(keyword, nil), do: keyword
  defp maybe_put_duration(keyword, seconds), do: Keyword.put(keyword, :duration_seconds, seconds)
end
