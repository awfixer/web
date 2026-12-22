defmodule Kingdombot do
  @moduledoc """
  Kingdombot is a Discord bot and companion web service for a single Discord
  server.

  The gateway connection is handled by Nostrum, slash commands are served by the
  Phoenix endpoint (usually through the Cloudflare Worker in `edge/`), and
  runtime state is kept in memory.
  """

  @doc """
  Returns the application version.
  """
  @spec version() :: String.t()
  def version do
    Application.spec(:kingdombot, :vsn) |> to_string()
  end
end
