defmodule Kingdombot.Discord.RoleCommands do
  @moduledoc """
  Owner-only role creation and sticky role management modals.

  `/create-role` opens a modal with a role name input, a color picker, and
  three permission pickers containing common presets and every Discord guild
  permission (split across selects because Discord limits a select to 25
  options and a modal to 5 top-level components).

  `/manage-role` opens a modal with a role selector, a username/user-ID input,
  and an optional remove checkbox. Assigning a role also records it as a sticky
  assignment, which `Kingdombot.Discord.RoleEnforcer` keeps re-applied.
  """

  alias Kingdombot.Discord.{DiscordApi, Ids, Owner, Permissions, RoleKeeper}

  require Logger

  @create_modal_id "create_role_modal"
  @manage_modal_id "manage_role_modal"
  @denied_message "Only the server owner can use role management commands."

  @type result :: {:ephemeral, String.t()}

  @doc "Returns the modal payload data for `/create-role`."
  @spec create_role_modal() :: map()
  def create_role_modal do
    permission_components =
      Enum.map(Permissions.groups(), fn group ->
        options = Permissions.options_for_group(group)

        label(
          group.label,
          group.description,
          %{
            type: 3,
            custom_id: group.custom_id,
            placeholder: "Select presets or permissions",
            min_values: 0,
            # Discord rejects max_values larger than the number of options.
            max_values: length(options),
            required: false,
            options: options
          }
        )
      end)

    %{
      custom_id: @create_modal_id,
      title: "Create Role",
      components:
        [
          label(
            "Role name",
            "1-100 characters. This will be the role's name.",
            %{
              type: 4,
              custom_id: "role_name",
              style: 1,
              min_length: 1,
              max_length: 100,
              required: true,
              placeholder: "e.g. Knight"
            }
          ),
          label(
            "Role color",
            "Optional hex like #5865F2 or a color name. Blank for no color.",
            %{
              type: 4,
              custom_id: "role_color",
              style: 1,
              max_length: 30,
              required: false,
              placeholder: "#5865F2"
            }
          )
        ] ++ permission_components
    }
  end

  @doc "Returns the modal payload data for `/manage-role`."
  @spec manage_role_modal() :: map()
  def manage_role_modal do
    %{
      custom_id: @manage_modal_id,
      title: "Manage Role",
      components: [
        label(
          "Role",
          "Select the role to keep stuck to the user.",
          %{
            type: 6,
            custom_id: "role_id",
            placeholder: "Choose a role",
            min_values: 1,
            max_values: 1,
            required: true
          }
        ),
        label(
          "User",
          "Type a username or paste a user ID.",
          %{
            type: 4,
            custom_id: "user_query",
            style: 1,
            min_length: 1,
            max_length: 100,
            required: true,
            placeholder: "username or user ID"
          }
        ),
        label(
          "Remove instead",
          "Check to stop enforcing and remove the role from the user.",
          %{
            type: 23,
            custom_id: "remove_assignment",
            default: false
          }
        )
      ]
    }
  end

  @doc """
  Handles `create_role_modal` and `manage_role_modal` submissions.

  Returns an ephemeral message result; all callers must be the configured
  server owner.
  """
  @spec handle_modal_submit(map() | struct(), keyword()) :: result()
  def handle_modal_submit(interaction, opts \\ []) do
    if Owner.owner?(interaction) do
      custom_id = modal_custom_id(interaction)

      case custom_id do
        @create_modal_id ->
          trace_modal(custom_id, fn -> create_role_from_modal(interaction, opts) end)

        @manage_modal_id ->
          trace_modal(custom_id, fn -> manage_role_from_modal(interaction, opts) end)

        _other ->
          {:ephemeral, "This modal is no longer supported."}
      end
    else
      {:ephemeral, @denied_message}
    end
  end

  defp trace_modal(custom_id, fun) do
    Kingdombot.Sentry.span(
      "discord.role_commands.modal",
      %{"discord.modal" => custom_id},
      fun
    )
  end

  defp create_role_from_modal(interaction, opts) do
    api = api(opts)
    fields = modal_fields(interaction)
    name = fields |> Map.get("role_name") |> string_value() |> String.trim()
    permissions = fields |> permission_values() |> Permissions.bitmask()

    with {:ok, guild_id} <- guild_id_from(interaction),
         :ok <- validate_role_name(name),
         {:ok, color} <- parse_color(Map.get(fields, "role_color")) do
      options = %{
        name: name,
        permissions: Integer.to_string(permissions),
        colors: %{
          primary_color: color,
          secondary_color: nil,
          tertiary_color: nil
        },
        hoist: false,
        mentionable: false
      }

      case api.create_role(guild_id, options, "Role created via Kingdombot") do
        {:ok, role} ->
          Logger.info("Created Discord role",
            discord_operation: "create_role",
            discord_guild_id: guild_id,
            discord_role_id: Map.get(role, :id)
          )

          Kingdombot.Sentry.count("discord.role_commands", %{
            action: "create_role",
            outcome: "success"
          })

          {:ephemeral, created_message(name, color, permissions)}

        {:error, reason} ->
          Kingdombot.Sentry.count("discord.role_commands", %{
            action: "create_role",
            outcome: "error"
          })

          {:ephemeral, api_error_message(:create_role, reason)}
      end
    else
      {:error, message} -> {:ephemeral, message}
    end
  end

  defp manage_role_from_modal(interaction, opts) do
    api = api(opts)
    keeper = keeper(opts)
    fields = modal_fields(interaction)

    result =
      with {:ok, guild_id} <- guild_id_from(interaction),
           {:ok, role_id} <- selected_role_id(fields),
           {:ok, query} <- selected_user_query(fields),
           {:ok, role} <- fetch_role(api, guild_id, role_id),
           :ok <- validate_role(role, guild_id),
           {:ok, user} <- resolve_user(api, guild_id, query) do
        if fields["remove_assignment"] == true do
          remove_sticky_role(api, keeper, guild_id, role, user)
        else
          assign_sticky_role(api, keeper, guild_id, role, user)
        end
      end

    case result do
      {:ok, message} -> {:ephemeral, message}
      {:error, message} -> {:ephemeral, message}
    end
  end

  defp label(label, description, component) do
    %{
      type: 18,
      label: label,
      description: description,
      component: component
    }
  end

  defp api(opts) do
    Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))
  end

  defp keeper(opts) do
    Keyword.get(opts, :keeper, RoleKeeper)
  end

  defp modal_custom_id(%{"data" => %{"custom_id" => id}}) when is_binary(id), do: id
  defp modal_custom_id(%{data: %{custom_id: id}}) when is_binary(id), do: id
  defp modal_custom_id(_interaction), do: nil

  defp guild_id_from(%{"guild_id" => id}), do: parse_guild_id(id)
  defp guild_id_from(%{guild_id: id}), do: parse_guild_id(id)
  defp guild_id_from(_interaction), do: {:error, "This command can only be used in the server."}

  defp parse_guild_id(id) do
    case Ids.parse(id) do
      {:ok, guild_id} -> {:ok, guild_id}
      :error -> {:error, "This command can only be used in the server."}
    end
  end

  defp modal_fields(interaction) do
    components =
      case interaction do
        %{"data" => %{"components" => components}} when is_list(components) -> components
        _other -> []
      end

    collect_components(components, %{})
  end

  defp collect_components(components, acc) when is_list(components) do
    Enum.reduce(components, acc, &collect_component/2)
  end

  defp collect_component(%{} = component, acc) do
    acc =
      case component do
        %{"custom_id" => custom_id} ->
          cond do
            Map.has_key?(component, "values") ->
              Map.put(acc, custom_id, component["values"])

            Map.has_key?(component, "value") ->
              Map.put(acc, custom_id, component["value"])

            true ->
              acc
          end

        _other ->
          acc
      end

    acc =
      if is_list(component["components"]) do
        collect_components(component["components"], acc)
      else
        acc
      end

    if is_map(component["component"]) do
      collect_component(component["component"], acc)
    else
      acc
    end
  end

  defp collect_component(_component, acc), do: acc

  defp permission_values(fields) do
    ["permissions_1", "permissions_2", "permissions_3"]
    |> Enum.flat_map(fn key ->
      case Map.get(fields, key) do
        values when is_list(values) -> Enum.filter(values, &is_binary/1)
        value when is_binary(value) -> [value]
        _other -> []
      end
    end)
  end

  defp string_value(value) when is_binary(value), do: value
  defp string_value(_value), do: ""

  defp validate_role_name(name) do
    cond do
      name == "" -> {:error, "Role name is required."}
      String.length(name) > 100 -> {:error, "Role names can be at most 100 characters."}
      true -> :ok
    end
  end

  @invalid_color_message "Role color must be a hex color like #5865F2, a color name, or blank."

  @color_names %{
    "none" => 0,
    "default" => 0,
    "black" => 0x000000,
    "white" => 0xFFFFFF,
    "gray" => 0x99AAB5,
    "grey" => 0x99AAB5,
    "dark gray" => 0x607D8B,
    "dark grey" => 0x607D8B,
    "blurple" => 0x5865F2,
    "red" => 0xED4245,
    "orange" => 0xE67E22,
    "yellow" => 0xFEE75C,
    "gold" => 0xF1C40F,
    "green" => 0x57F287,
    "dark green" => 0x2ECC71,
    "lime" => 0xA3E635,
    "mint" => 0x98FF98,
    "teal" => 0x1ABC9C,
    "cyan" => 0x00FFFF,
    "blue" => 0x3498DB,
    "dark blue" => 0x34495E,
    "indigo" => 0x4B0082,
    "purple" => 0x9B59B6,
    "dark purple" => 0x71368A,
    "magenta" => 0xEB459E,
    "pink" => 0xFF69B4,
    "coral" => 0xFF7F50,
    "brown" => 0x8B4513
  }

  defp parse_color(nil), do: {:ok, 0}

  defp parse_color(color) when is_integer(color) and color >= 0 and color <= 0xFFFFFF do
    {:ok, color}
  end

  defp parse_color(color) when is_binary(color) do
    trimmed = color |> String.trim() |> String.downcase()

    cond do
      trimmed == "" ->
        {:ok, 0}

      Map.has_key?(@color_names, trimmed) ->
        {:ok, Map.fetch!(@color_names, trimmed)}

      true ->
        parse_hex_color(trimmed)
    end
  end

  defp parse_color(_color), do: {:error, @invalid_color_message}

  defp parse_hex_color(value) do
    hex =
      value
      |> String.trim_leading("#")
      |> String.trim_leading("0x")

    cond do
      byte_size(hex) in [3, 6] and Regex.match?(~r/^[0-9a-f]+$/, hex) ->
        expanded =
          if byte_size(hex) == 3 do
            hex |> String.graphemes() |> Enum.map_join(&(&1 <> &1))
          else
            hex
          end

        {:ok, String.to_integer(expanded, 16)}

      true ->
        case Integer.parse(value) do
          {number, ""} when number >= 0 and number <= 0xFFFFFF -> {:ok, number}
          _ -> {:error, @invalid_color_message}
        end
    end
  end

  defp selected_role_id(fields) do
    value =
      case Map.get(fields, "role_id") do
        [role_id | _rest] -> role_id
        role_id -> role_id
      end

    case Ids.parse(value) do
      {:ok, role_id} -> {:ok, role_id}
      :error -> {:error, "Select a role."}
    end
  end

  defp selected_user_query(fields) do
    query = fields |> Map.get("user_query") |> string_value() |> String.trim()

    if query == "" do
      {:error, "Enter a username or user ID."}
    else
      {:ok, query}
    end
  end

  defp fetch_role(api, guild_id, role_id) do
    case api.get_roles(guild_id) do
      {:ok, roles} when is_list(roles) ->
        case Enum.find(roles, &(Map.get(&1, :id) == role_id)) do
          nil -> {:error, "That role no longer exists in this server."}
          role -> {:ok, role}
        end

      {:error, reason} ->
        {:error, api_error_message(:manage_role, reason)}

      other ->
        {:error, "Could not load roles: #{inspect(other)}"}
    end
  end

  defp validate_role(role, guild_id) do
    cond do
      Map.get(role, :id) == guild_id ->
        {:error, "The @everyone role can't be assigned."}

      Map.get(role, :managed) == true ->
        {:error, "That role is managed by an integration and can't be assigned manually."}

      true ->
        :ok
    end
  end

  defp resolve_user(api, guild_id, query) do
    case parse_user_id_reference(query) do
      {:ok, user_id} ->
        case api.get_member(guild_id, user_id) do
          {:ok, member} ->
            {:ok, %{user_id: Map.get(member, :user_id) || user_id, username: nil}}

          {:error, reason} ->
            {:error, member_lookup_error(reason)}
        end

      :error ->
        search_user(api, guild_id, query)
    end
  end

  defp parse_user_id_reference(query) do
    query = String.trim(query)

    cond do
      match = Regex.run(~r/^<@!?(\d+)>$/, query) ->
        Ids.parse(Enum.at(match, 1))

      Regex.match?(~r/^\d{15,21}$/, query) ->
        Ids.parse(query)

      true ->
        :error
    end
  end

  defp search_user(api, guild_id, query) do
    query = query |> String.trim() |> String.trim_leading("@")

    if query == "" do
      {:error, "Enter a username or user ID."}
    else
      case api.search_members(guild_id, query) do
        {:ok, results} when is_list(results) ->
          pick_search_match(results, query)

        {:error, reason} ->
          {:error, api_error_message(:search_member, reason)}

        other ->
          {:error, "Could not search members: #{inspect(other)}"}
      end
    end
  end

  defp pick_search_match(results, query) do
    valid_results = Enum.filter(results, &(Map.get(&1, :user_id) != nil))

    exact_matches =
      Enum.filter(valid_results, fn result ->
        query_downcase = String.downcase(query)

        result
        |> member_names()
        |> Enum.any?(&(String.downcase(&1) == query_downcase))
      end)

    cond do
      length(exact_matches) == 1 ->
        {:ok, normalize_user(hd(exact_matches))}

      length(exact_matches) > 1 ->
        {:error, ambiguous_user_message(query, exact_matches)}

      valid_results == [] ->
        {:error, "No member found matching \"#{query}\". Try pasting their user ID."}

      length(valid_results) == 1 ->
        {:ok, normalize_user(hd(valid_results))}

      true ->
        {:error, ambiguous_user_message(query, valid_results)}
    end
  end

  defp member_names(result) do
    [
      Map.get(result, :username),
      Map.get(result, :global_name),
      Map.get(result, :nick)
    ]
    |> Enum.filter(&(is_binary(&1) and &1 != ""))
  end

  defp normalize_user(result) do
    %{
      user_id: Map.get(result, :user_id),
      username:
        Map.get(result, :username) || Map.get(result, :global_name) || Map.get(result, :nick)
    }
  end

  defp ambiguous_user_message(query, results) do
    candidates =
      results
      |> Enum.take(5)
      |> Enum.map(fn result ->
        name = List.first(member_names(result)) || "unknown"
        "#{name} (ID #{Map.get(result, :user_id)})"
      end)
      |> Enum.join(", ")

    "Multiple members matched \"#{query}\". Use a user ID instead: #{candidates}."
  end

  defp member_lookup_error(%Nostrum.Error.ApiError{status_code: 404} = reason) do
    if error_code(reason) in [10_007, "10007"] do
      "No member with that user ID was found in this server."
    else
      api_error_message(:manage_role, reason)
    end
  end

  defp member_lookup_error(reason), do: api_error_message(:manage_role, reason)

  defp assign_sticky_role(api, keeper, guild_id, role, user) do
    role_id = Map.fetch!(role, :id)
    role_name = Map.get(role, :name, "role")

    case normalize_api_result(
           api.add_member_role(
             guild_id,
             user.user_id,
             role_id,
             "Sticky role assigned by server owner"
           )
         ) do
      :ok ->
        RoleKeeper.assign(guild_id, role_id, user.user_id, keeper)

        Logger.info("Assigned sticky Discord role",
          discord_operation: "assign_sticky_role",
          discord_guild_id: guild_id,
          discord_role_id: role_id,
          discord_user_id: user.user_id
        )

        Kingdombot.Sentry.count("discord.role_commands", %{
          action: "assign_sticky_role",
          outcome: "success"
        })

        {:ok,
         "Role **#{role_name}** is now stuck to #{user_label(user)}. I'll re-add it whenever it's removed."}

      {:error, reason} ->
        Kingdombot.Sentry.count("discord.role_commands", %{
          action: "assign_sticky_role",
          outcome: "error"
        })

        {:error, api_error_message(:assign_role, reason)}
    end
  end

  defp remove_sticky_role(api, keeper, guild_id, role, user) do
    role_id = Map.fetch!(role, :id)
    role_name = Map.get(role, :name, "role")

    # Stop enforcing before removing the role so the resulting member update
    # cannot race with the enforcer and re-add it.
    RoleKeeper.unassign(guild_id, role_id, user.user_id, keeper)

    case normalize_api_result(
           api.remove_member_role(
             guild_id,
             user.user_id,
             role_id,
             "Sticky role removed by server owner"
           )
         ) do
      :ok ->
        Logger.info("Removed sticky Discord role",
          discord_operation: "remove_sticky_role",
          discord_guild_id: guild_id,
          discord_role_id: role_id,
          discord_user_id: user.user_id
        )

        Kingdombot.Sentry.count("discord.role_commands", %{
          action: "remove_sticky_role",
          outcome: "success"
        })

        {:ok, "Removed sticky role **#{role_name}** from #{user_label(user)}."}

      {:error, reason} ->
        # The role is still present if Discord rejected the removal.
        RoleKeeper.assign(guild_id, role_id, user.user_id, keeper)

        Kingdombot.Sentry.count("discord.role_commands", %{
          action: "remove_sticky_role",
          outcome: "error"
        })

        {:error, api_error_message(:remove_role, reason)}
    end
  end

  defp normalize_api_result(:ok), do: :ok
  defp normalize_api_result({:ok}), do: :ok
  defp normalize_api_result({:ok, _body}), do: :ok
  defp normalize_api_result({:error, _reason} = error), do: error

  defp user_label(%{username: username, user_id: user_id})
       when is_binary(username) and username != "" do
    "@#{username} (ID #{user_id})"
  end

  defp user_label(%{user_id: user_id}), do: "user #{user_id}"

  defp created_message(name, color, permissions) do
    labels = Permissions.labels_for_mask(permissions)

    permission_text =
      case labels do
        [] ->
          "no permissions"

        labels ->
          shown = labels |> Enum.take(8) |> Enum.join(", ")
          extra = length(labels) - 8

          if extra > 0 do
            "#{length(labels)} permissions (#{shown}, +#{extra} more)"
          else
            "#{length(labels)} permission(s) (#{shown})"
          end
      end

    "Created role **#{name}** with color #{format_color(color)} and #{permission_text}."
  end

  defp format_color(0), do: "no color"

  defp format_color(color) do
    "#" <>
      (color
       |> Integer.to_string(16)
       |> String.pad_leading(6, "0")
       |> String.upcase())
  end

  defp api_error_message(action, %Nostrum.Error.ApiError{status_code: status} = error) do
    detail = error_detail(error)

    cond do
      status == 403 ->
        "#{action_label(action)} failed: Discord denied the request (#{detail}). Make sure my bot role has Manage Roles and is above the target role."

      status == 404 ->
        "#{action_label(action)} failed: Discord couldn't find that role or member (#{detail})."

      true ->
        "#{action_label(action)} failed: Discord returned HTTP #{status} (#{detail})."
    end
  end

  defp api_error_message(action, reason) do
    "#{action_label(action)} failed: #{inspect(reason)}"
  end

  defp error_detail(%Nostrum.Error.ApiError{response: response}), do: error_detail(response)

  defp error_detail(%{code: code, message: message}), do: "#{code}: #{message}"
  defp error_detail(%{"code" => code, "message" => message}), do: "#{code}: #{message}"
  defp error_detail(response) when is_binary(response), do: response
  defp error_detail(response), do: inspect(response)

  defp error_code(%Nostrum.Error.ApiError{response: response}), do: error_code(response)
  defp error_code(%{code: code}), do: code
  defp error_code(%{"code" => code}), do: code
  defp error_code(_response), do: nil

  defp action_label(:create_role), do: "Creating the role"
  defp action_label(:assign_role), do: "Assigning the role"
  defp action_label(:remove_role), do: "Removing the role"
  defp action_label(:search_member), do: "Searching members"
  defp action_label(:manage_role), do: "Managing the role"
end
