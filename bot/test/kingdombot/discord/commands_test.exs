defmodule Kingdombot.Discord.CommandsTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.Commands

  @user_app_commands ["ping", "status", "track", "album", "artist"]
  @guild_only_commands ["create-role", "manage-role"]

  test "registers user app commands globally for guild and user installs" do
    definitions = Commands.definitions()

    for name <- @user_app_commands do
      assert definition = Enum.find(definitions, &(&1.name == name))
      assert definition.type == 1
      assert definition.integration_types == [0, 1]
      assert definition.contexts == [0, 1, 2]
    end
  end

  test "keeps role management commands guild install and guild context only" do
    definitions = Commands.definitions()

    for name <- @guild_only_commands do
      assert definition = Enum.find(definitions, &(&1.name == name))
      assert definition.type == 1
      assert definition.integration_types == [0]
      assert definition.contexts == [0]
      assert definition.default_member_permissions == "0"
    end
  end
end
