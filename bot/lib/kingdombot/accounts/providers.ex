defmodule Kingdombot.Accounts.Providers do
  @moduledoc """
  Registry of providers that can be linked from the dashboard.

  Provider IDs are the URL-safe strings used in routes and in the account
  store. They are explicitly mapped to modules so request input is never
  converted to atoms.
  """

  alias Kingdombot.Accounts.{GitHub, Spotify}

  @providers [
    %{
      id: "spotify",
      key: :spotify,
      label: "Spotify",
      module: Spotify,
      description:
        "Powers /track, /album, and /artist in Discord. Personal-tier apps allow the owner plus up to 5 allowlisted users."
    },
    %{
      id: "github",
      key: :github,
      label: "GitHub",
      module: GitHub,
      description: "Links your GitHub profile to the dashboard."
    }
  ]

  @spec all() :: [map()]
  def all, do: @providers

  @spec get(String.t() | term()) :: {:ok, map()} | :error
  def get(id) when is_binary(id) do
    case Enum.find(@providers, &(&1.id == id)) do
      nil -> :error
      provider -> {:ok, provider}
    end
  end

  def get(_id), do: :error

  @spec provider_id(atom()) :: String.t() | nil
  def provider_id(:spotify), do: "spotify"
  def provider_id(:github), do: "github"
  def provider_id(_provider), do: nil
end
