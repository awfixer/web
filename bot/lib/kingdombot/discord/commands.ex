defmodule Kingdombot.Discord.Commands do
  @moduledoc """
  Slash command definitions and handlers.

  Commands are registered globally so they are available as user-installable
  app commands across Discord servers, bot DMs, and private channels. Role
  management is guild-install and guild-context only.
  """

  alias Kingdombot.Discord.{Owner, PurgeCommand, TrackCommands}
  alias Kingdombot.Discord.RoleCommands
  alias Kingdombot.Status

  @owner_only_message "Only the server owner can use role management commands."

  # Discord Application Integration Types: GUILD_INSTALL (0), USER_INSTALL (1).
  @guild_install 0
  @user_install 1

  # Discord Interaction Context Types: GUILD (0), BOT_DM (1), PRIVATE_CHANNEL (2).
  @guild_context 0
  @bot_dm_context 1
  @private_channel_context 2

  @user_app_context %{
    integration_types: [@guild_install, @user_install],
    contexts: [@guild_context, @bot_dm_context, @private_channel_context]
  }

  @guild_only_context %{
    integration_types: [@guild_install],
    contexts: [@guild_context]
  }

  @user_only_context %{
    integration_types: [@user_install],
    contexts: [@bot_dm_context, @private_channel_context]
  }

  @definitions [
    Map.merge(
      %{
        name: "ping",
        description: "Check whether Kingdombot is online.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "status",
        description: "Show Kingdombot runtime status.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "create-role",
        description: "Owner only: create a role with a name, color, and permissions.",
        type: 1,
        default_member_permissions: "0"
      },
      @guild_only_context
    ),
    Map.merge(
      %{
        name: "manage-role",
        description: "Owner only: assign a sticky role to a member.",
        type: 1,
        default_member_permissions: "0"
      },
      @guild_only_context
    ),
    Map.merge(
      %{
        name: "link",
        description: "Connect Spotify to Kingdombot.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "track",
        description: "Share the track you're currently playing on Spotify.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "album",
        description: "Share the album of the track you're playing on Spotify.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "artist",
        description: "Share the artist of the track you're playing on Spotify.",
        type: 1
      },
      @user_app_context
    ),
    Map.merge(
      %{
        name: "purge",
        description: "Delete your own messages from the last 14 days in this DM or group DM.",
        type: 1
      },
      @user_only_context
    )
  ]

  @doc """
  Returns the Discord application command definitions sent to Discord.
  """
  @spec definitions() :: [map()]
  def definitions, do: @definitions

  @doc """
  Handles a slash command by name.
  """
  @spec handle(String.t() | nil, map() | struct(), keyword()) ::
          {:message, String.t()}
          | {:ephemeral, String.t()}
          | {:embed, map()}
          | {:modal, map()}
          | :unknown
  def handle(name, interaction, opts \\ [])

  def handle("ping", _interaction, _opts), do: {:message, "`[pong]` online."}

  def handle("status", _interaction, _opts) do
    summary = Status.summary()
    discord = summary.discord

    details = [
      "`[status]` Kingdombot is online.",
      "`[gateway]` #{discord_state(discord.state)}",
      "`[uptime]` #{format_uptime(summary.uptime_seconds)}"
    ]

    {:ephemeral, Enum.join(details, "\n")}
  end

  def handle("create-role", interaction, _opts) do
    if Owner.owner?(interaction) do
      {:modal, RoleCommands.create_role_modal()}
    else
      {:ephemeral, @owner_only_message}
    end
  end

  def handle("manage-role", interaction, _opts) do
    if Owner.owner?(interaction) do
      {:modal, RoleCommands.manage_role_modal()}
    else
      {:ephemeral, @owner_only_message}
    end
  end

  def handle("link", _interaction, _opts), do: TrackCommands.link_instructions()

  def handle(name, interaction, opts) when name in ["track", "album", "artist"] do
    TrackCommands.handle(name, interaction, opts)
  end

  def handle("purge", interaction, opts), do: PurgeCommand.handle(interaction, opts)

  def handle(_name, _interaction, _opts), do: :unknown

  defp discord_state(:connected), do: "connected"
  defp discord_state(:connecting), do: "connecting"
  defp discord_state(:disconnected), do: "disconnected"
  defp discord_state(:disabled), do: "not enabled"

  defp format_uptime(total_seconds) when is_integer(total_seconds) and total_seconds >= 0 do
    days = div(total_seconds, 86_400)
    hours = div(rem(total_seconds, 86_400), 3600)
    minutes = div(rem(total_seconds, 3600), 60)
    seconds = rem(total_seconds, 60)

    [
      days > 0 && "#{days}d",
      hours > 0 && "#{hours}h",
      minutes > 0 && "#{minutes}m",
      "#{seconds}s"
    ]
    |> Enum.filter(& &1)
    |> Enum.join(" ")
  end
end
