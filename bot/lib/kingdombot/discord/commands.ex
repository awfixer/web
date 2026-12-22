defmodule Kingdombot.Discord.Commands do
  @moduledoc """
  Guild slash command definitions and handlers.

  Commands are registered as guild commands so updates are available
  immediately in the single server this bot serves.
  """

  alias Kingdombot.Discord.{Owner, TrackCommands}
  alias Kingdombot.Discord.RoleCommands
  alias Kingdombot.Status

  @owner_only_message "Only the server owner can use role management commands."

  @definitions [
    %{
      name: "ping",
      description: "Check whether Kingdombot is online.",
      type: 1
    },
    %{
      name: "status",
      description: "Show Kingdombot runtime status.",
      type: 1
    },
    %{
      name: "create-role",
      description: "Owner only: create a role with a name, color, and permissions.",
      type: 1,
      default_member_permissions: "0"
    },
    %{
      name: "manage-role",
      description: "Owner only: assign a sticky role to a member.",
      type: 1,
      default_member_permissions: "0"
    },
    %{
      name: "track",
      description: "Share the track you're currently playing on Spotify.",
      type: 1
    },
    %{
      name: "album",
      description: "Share the album of the track you're playing on Spotify.",
      type: 1
    },
    %{
      name: "artist",
      description: "Share the artist of the track you're playing on Spotify.",
      type: 1
    }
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

  def handle(name, interaction, opts) when name in ["track", "album", "artist"] do
    TrackCommands.handle(name, interaction, opts)
  end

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
