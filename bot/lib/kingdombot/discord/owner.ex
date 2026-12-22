defmodule Kingdombot.Discord.Owner do
  @moduledoc """
  Server-owner-only access control for Discord interactions.

  Commands and modals are keyed to `DISCORD_OWNER_ID` (defaults to the owner of
  the single guild Kingdom Bot serves). The ID is checked from the interaction
  caller on both the slash command invocation and the modal submission.
  """

  alias Kingdombot.Discord.Ids

  @default_owner_id "940285292944961537"

  @doc "Returns the configured owner user ID as an integer, or `nil` if invalid."
  @spec owner_id() :: integer() | nil
  def owner_id do
    case Ids.parse(Application.get_env(:kingdombot, :discord_owner_id, @default_owner_id)) do
      {:ok, id} -> id
      :error -> nil
    end
  end

  @doc "Returns true when the interaction was invoked by the configured owner."
  @spec owner?(map() | struct()) :: boolean()
  def owner?(interaction) do
    owner_id = owner_id()

    case interaction_user_id(interaction) do
      nil -> false
      user_id -> owner_id != nil and user_id == owner_id
    end
  end

  @doc "Extracts the invoking user's ID from HTTP payloads and Nostrum structs."
  @spec interaction_user_id(map() | struct() | term()) :: integer() | nil
  def interaction_user_id(%{"member" => %{"user" => %{"id" => id}}}), do: parse_id(id)
  def interaction_user_id(%{"user" => %{"id" => id}}), do: parse_id(id)
  def interaction_user_id(%{"member" => %{"user_id" => id}}), do: parse_id(id)

  def interaction_user_id(%Nostrum.Struct.Interaction{
        user: %Nostrum.Struct.User{id: id}
      }),
      do: parse_id(id)

  def interaction_user_id(%Nostrum.Struct.Interaction{
        member: %Nostrum.Struct.Guild.Member{user_id: id}
      }),
      do: parse_id(id)

  def interaction_user_id(%Nostrum.Struct.Interaction{user: %{id: id}}), do: parse_id(id)
  def interaction_user_id(_interaction), do: nil

  defp parse_id(id) do
    case Ids.parse(id) do
      {:ok, integer} -> integer
      :error -> nil
    end
  end
end
