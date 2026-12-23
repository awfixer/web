defmodule Kingdombot.Discord.RoleCommandsTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.{Interactions, Permissions, RoleCommands, RoleKeeper}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Guild.Member
  alias Nostrum.Struct.Guild.Role
  alias Nostrum.Struct.User

  @guild_id 100
  @role_id 333_333_333_333_333_333
  @user_id 222_222_222_222_222_222
  @owner_id 940_285_292_944_961_537

  setup do
    TestDiscordApi.reset()

    keeper = :"role_keeper_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({RoleKeeper, name: keeper, file: nil}, id: keeper)
    start_supervised!(spec)

    owner_id =
      case Application.get_env(:kingdombot, :discord_owner_id) do
        value when is_binary(value) and value != "" -> value
        _other -> Kingdombot.Discord.Owner.default_owner_id()
      end
      |> String.to_integer()

    %{keeper: keeper, owner_id: owner_id, opts: [api: TestDiscordApi, keeper: keeper]}
  end

  defp create_payload(name, color, permissions, opts) do
    components = [
      label_component("role_name", %{"type" => 4, "value" => name}),
      label_component("role_color", %{"type" => 4, "value" => color})
    ]

    permission_components =
      permissions
      |> Enum.with_index(1)
      |> Enum.map(fn {values, index} ->
        label_component("permissions_#{index}", %{"type" => 3, "values" => values})
      end)

    modal_payload("create_role_modal", components ++ permission_components, opts)
  end

  defp manage_payload(role_ids, query, remove?, opts) do
    components = [
      label_component("role_id", %{"type" => 6, "values" => role_ids}),
      label_component("user_query", %{"type" => 4, "value" => query}),
      label_component("remove_assignment", %{"type" => 23, "value" => remove?})
    ]

    modal_payload("manage_role_modal", components, opts)
  end

  defp label_component(custom_id, component) do
    %{
      "type" => 18,
      "component" => Map.put(component, "custom_id", custom_id)
    }
  end

  defp modal_payload(custom_id, components, opts) do
    %{
      "type" => 5,
      "data" => %{"custom_id" => custom_id, "components" => components},
      "guild_id" => to_string(Keyword.get(opts, :guild_id, @guild_id)),
      "member" => %{
        "user" => %{"id" => to_string(Keyword.get(opts, :user_id, @owner_id))}
      }
    }
  end

  defp command_payload(name, user_id) do
    %{
      "type" => 2,
      "data" => %{"name" => name},
      "guild_id" => to_string(@guild_id),
      "member" => %{"user" => %{"id" => to_string(user_id)}}
    }
  end

  defp ephemeral_response(conn_response) do
    assert %{type: 4, data: %{flags: 64, content: content}} = conn_response
    content
  end

  describe "create-role modal" do
    test "has five top-level components including name, color, and every permission" do
      modal = RoleCommands.create_role_modal()

      assert modal.custom_id == "create_role_modal"
      assert String.length(modal.title) <= 45
      assert length(modal.components) == 5

      assert Enum.all?(modal.components, fn component ->
               String.length(component.label) <= 45 and
                 String.length(component.description) <= 100
             end)

      [name, color | permission_groups] = modal.components
      assert name.component.type == 4
      assert name.component.custom_id == "role_name"
      assert color.component.type == 4
      assert color.component.custom_id == "role_color"
      assert length(permission_groups) == 3

      total_text =
        modal.components
        |> Enum.map(fn component ->
          String.length(component.label) +
            String.length(component.description) +
            case component.component do
              %{options: options} ->
                Enum.reduce(options, 0, fn option, acc ->
                  acc + String.length(option.label) + String.length(option.value)
                end)

              _other ->
                0
            end
        end)
        |> Enum.sum()

      assert total_text <= 4000

      select_values =
        Enum.flat_map(permission_groups, fn group ->
          assert group.component.type == 3
          assert group.component.min_values == 0
          assert group.component.required == false
          assert length(group.component.options) <= 25
          assert group.component.max_values <= length(group.component.options)
          assert group.component.max_values >= group.component.min_values
          Enum.map(group.component.options, & &1.value)
        end)

      assert Enum.take(hd(permission_groups).component.options, 3) |> Enum.map(& &1.value) == [
               "preset_member",
               "preset_moderator",
               "preset_administrator"
             ]

      assert Enum.all?(Permissions.all(), &(&1.key in select_values))
    end

    test "opens for the owner and rejects everyone else" do
      owner_response = Interactions.handle(command_payload("create-role", @owner_id))

      assert %{type: 9, data: %{custom_id: "create_role_modal"}} = owner_response

      denied = Interactions.handle(command_payload("create-role", @owner_id + 1))
      assert ephemeral_response(denied) =~ "Only the server owner"
    end

    test "opens for the owner over the gateway struct path" do
      interaction = %Nostrum.Struct.Interaction{
        type: 2,
        data: %Nostrum.Struct.ApplicationCommandInteractionData{name: "create-role"},
        user: %User{id: @owner_id}
      }

      assert %{type: 9, data: %{custom_id: "create_role_modal"}} =
               Interactions.handle(interaction)
    end

    test "creates a role with name, color, and combined permissions", %{opts: opts} do
      TestDiscordApi.configure(create_role: {:ok, %Role{id: @role_id, name: "Knight"}})

      payload =
        create_payload(
          "  Knight  ",
          "#5865F2",
          [["preset_member"], ["MANAGE_ROLES"], []],
          user_id: @owner_id
        )

      content =
        payload
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Created role **Knight**"
      assert content =~ "#5865F2"
      assert content =~ "16 permissions"
      assert content =~ "View Channels"

      assert [{:create_role, [@guild_id, options, _reason]}] = TestDiscordApi.calls()

      expected_permissions =
        Permissions.bitmask(["preset_member", "MANAGE_ROLES"])

      assert options == %{
               name: "Knight",
               permissions: Integer.to_string(expected_permissions),
               colors: %{primary_color: 0x5865F2, secondary_color: nil, tertiary_color: nil},
               hoist: false,
               mentionable: false
             }
    end

    test "leaves color unset when the color input is blank", %{opts: opts} do
      TestDiscordApi.configure(create_role: {:ok, %Role{id: @role_id, name: "Plain"}})

      content =
        create_payload("Plain", "   ", [[], [], []], user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "no color"
      assert content =~ "no permissions"

      assert [{:create_role, [_guild_id, options, _reason]}] = TestDiscordApi.calls()
      assert options.colors.primary_color == 0
      assert options.permissions == "0"
    end

    test "accepts color names and rejects invalid colors", %{opts: opts} do
      TestDiscordApi.configure(create_role: {:ok, %Role{id: @role_id, name: "Blue"}})

      content =
        create_payload("Blue", "blue", [[], [], []], user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "#3498DB"
      assert [{:create_role, [_guild_id, options, _reason]}] = TestDiscordApi.calls()
      assert options.colors.primary_color == 0x3498DB

      TestDiscordApi.reset()

      content =
        create_payload("Blue", "not-a-color", [[], [], []], user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Role color must be a hex color"
      assert TestDiscordApi.calls() == []
    end

    test "rejects empty names before calling Discord", %{opts: opts} do
      content =
        create_payload("   ", 0, [[], [], []], user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Role name is required"
      assert TestDiscordApi.calls() == []
    end

    test "rejects modal submissions from non-owners", %{opts: opts} do
      content =
        create_payload("Knight", 0, [[], [], []], user_id: @owner_id + 1)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Only the server owner"
      assert TestDiscordApi.calls() == []
    end

    test "defers the HTTP modal submit and edits the original response", %{opts: opts} do
      TestDiscordApi.configure(create_role: {:ok, %Role{id: @role_id, name: "Knight"}})
      parent = self()

      payload =
        create_payload("Knight", 0, [[], [], []], user_id: @owner_id)
        |> Map.put("application_id", "999999999999999999")
        |> Map.put("token", "interaction-token")

      response =
        Interactions.handle(
          payload,
          opts ++
            [
              defer_modal_submits: true,
              start_task: fn fun ->
                fun.()
                {:ok, self()}
              end,
              edit_response: fn application_id, token, content ->
                send(parent, {:edited, application_id, token, content})
                :ok
              end
            ]
        )

      assert response == %{type: 5, data: %{flags: 64}}
      assert_receive {:edited, "999999999999999999", "interaction-token", content}
      assert content =~ "Created role **Knight**"
    end

    test "returns a friendly error when Discord denies role creation", %{opts: opts} do
      TestDiscordApi.configure(
        create_role:
          {:error,
           %Nostrum.Error.ApiError{
             status_code: 403,
             response: %{code: 50_013, message: "Missing Permissions"}
           }}
      )

      content =
        create_payload("Knight", 0, [[], [], []], user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Manage Roles"
      assert content =~ "Missing Permissions"
    end
  end

  describe "manage-role modal" do
    test "has a role selector, user input, and remove checkbox" do
      modal = RoleCommands.manage_role_modal()

      assert modal.custom_id == "manage_role_modal"
      assert String.length(modal.title) <= 45

      assert [role, user, remove] = modal.components
      assert role.component.type == 6
      assert role.component.custom_id == "role_id"
      assert user.component.type == 4
      assert user.component.custom_id == "user_query"
      assert remove.component.type == 23
      assert remove.component.custom_id == "remove_assignment"
    end

    test "opens for the owner and rejects everyone else" do
      assert %{type: 9, data: %{custom_id: "manage_role_modal"}} =
               Interactions.handle(command_payload("manage-role", @owner_id))

      denied = Interactions.handle(command_payload("manage-role", @owner_id + 1))
      assert ephemeral_response(denied) =~ "Only the server owner"
    end

    test "assigns a sticky role by user ID", %{opts: opts, keeper: keeper} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member: {:ok, %Member{user_id: @user_id, roles: []}},
        add_member_role: :ok
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Role **Knight** is now stuck"
      assert content =~ "user #{@user_id}"

      assert RoleKeeper.assignments(keeper) == [
               %{guild_id: @guild_id, role_id: @role_id, user_id: @user_id}
             ]

      assert [
               {:get_roles, [@guild_id]},
               {:get_member, [@guild_id, @user_id]},
               {:add_member_role, [@guild_id, @user_id, @role_id, _reason]}
             ] = TestDiscordApi.calls()
    end

    test "assigns by mention and by unique username search", %{opts: opts, keeper: keeper} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member: {:ok, %Member{user_id: @user_id, roles: []}},
        search_members:
          {:ok,
           [
             %{
               user_id: @user_id,
               username: "alice",
               global_name: "Alice",
               nick: nil,
               roles: []
             }
           ]},
        add_member_role: :ok
      )

      content =
        manage_payload([to_string(@role_id)], "<@#{@user_id}>", false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "is now stuck"

      content =
        manage_payload([to_string(@role_id)], "@alice", false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "@alice"
      assert RoleKeeper.count(keeper) == 1

      calls = TestDiscordApi.calls()
      assert {:search_members, [@guild_id, "alice"]} in calls
    end

    test "prefers an exact username match over a prefix match", %{opts: opts} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        search_members:
          {:ok,
           [
             %{user_id: 1, username: "alice2", global_name: nil, nick: nil, roles: []},
             %{user_id: 2, username: "alice", global_name: nil, nick: nil, roles: []}
           ]},
        add_member_role: :ok
      )

      content =
        manage_payload([to_string(@role_id)], "alice", false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "is now stuck"

      assert Enum.any?(TestDiscordApi.calls(), fn
               {:add_member_role, [@guild_id, 2, @role_id, _reason]} -> true
               _call -> false
             end)
    end

    test "asks for a user ID when username search is ambiguous", %{opts: opts} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        search_members:
          {:ok,
           [
             %{user_id: 1, username: "alice2", global_name: nil, nick: nil, roles: []},
             %{user_id: 2, username: "alice3", global_name: nil, nick: nil, roles: []}
           ]}
      )

      content =
        manage_payload([to_string(@role_id)], "ali", false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Multiple members matched"
      assert content =~ "ID 1"
      assert content =~ "ID 2"
      refute Enum.any?(TestDiscordApi.calls(), fn {name, _args} -> name == :add_member_role end)
    end

    test "rejects @everyone and managed roles", %{opts: opts} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @guild_id, name: "@everyone", managed: false}]}
      )

      content =
        manage_payload([to_string(@guild_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "@everyone"

      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Bot", managed: true}]}
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "managed by an integration"
    end

    test "returns a friendly error when the role is missing or the member is not found", %{
      opts: opts
    } do
      TestDiscordApi.configure(get_roles: {:ok, []})

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "no longer exists"

      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member:
          {:error,
           %Nostrum.Error.ApiError{
             status_code: 404,
             response: %{code: 10_007, message: "Unknown Member"}
           }}
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "No member with that user ID"
    end

    test "returns a friendly error when assigning fails", %{opts: opts, keeper: keeper} do
      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member: {:ok, %Member{user_id: @user_id, roles: []}},
        add_member_role:
          {:error,
           %Nostrum.Error.ApiError{
             status_code: 403,
             response: %{code: 50_013, message: "Missing Permissions"}
           }}
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), false, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Manage Roles"
      assert RoleKeeper.count(keeper) == 0
    end

    test "removes the sticky assignment when the checkbox is checked", %{
      opts: opts,
      keeper: keeper
    } do
      :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member: {:ok, %Member{user_id: @user_id, roles: [@role_id]}},
        remove_member_role: :ok
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), true, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Removed sticky role **Knight**"
      assert RoleKeeper.count(keeper) == 0

      assert Enum.any?(TestDiscordApi.calls(), fn
               {:remove_member_role, [@guild_id, @user_id, @role_id, _reason]} -> true
               _call -> false
             end)
    end

    test "keeps the sticky assignment if removing the role fails", %{opts: opts, keeper: keeper} do
      :ok = RoleKeeper.assign(@guild_id, @role_id, @user_id, keeper)

      TestDiscordApi.configure(
        get_roles: {:ok, [%Role{id: @role_id, name: "Knight", managed: false}]},
        get_member: {:ok, %Member{user_id: @user_id, roles: [@role_id]}},
        remove_member_role:
          {:error,
           %Nostrum.Error.ApiError{
             status_code: 403,
             response: %{code: 50_013, message: "Missing Permissions"}
           }}
      )

      content =
        manage_payload([to_string(@role_id)], to_string(@user_id), true, user_id: @owner_id)
        |> Interactions.handle(opts)
        |> ephemeral_response()

      assert content =~ "Manage Roles"
      assert RoleKeeper.count(keeper) == 1
    end
  end
end
