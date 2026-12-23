defmodule Nostrum.Struct.AutoModerationRule.Action do
  @moduledoc """
  Defines an action to be taken when a rule is triggered.
  """
  @moduledoc since: "0.7.0"

  alias Nostrum.Struct.AutoModerationRule.ActionMetadata
  alias Nostrum.Util

  defstruct [
    :type,
    :metadata
  ]

  @typedoc """
  The type of action to be taken.

  | value | action | description
  | ---- | ---- | -----------
  |`1` | `BLOCK_MESSAGE` | Blocks the message from being created
  | `2` | `SEND_ALERT_MESSAGE` | Logs the content of the message in the specified channel
  | `3` | `TIMEOUT` | timeout a user for a specified duration
  | `4` | `BLOCK_MEMBER_INTERACTION` | prevents a member from using text, voice, or other interactions (quarantine)
  """
  @type action_type :: 1..4

  @type metadata :: ActionMetadata.t() | nil

  @type t :: %__MODULE__{
          type: action_type(),
          metadata: metadata()
        }

  @doc false
  def to_struct(map) do
    new =
      map
      |> Map.new(fn {k, v} -> {Util.maybe_to_atom(k), v} end)
      |> Map.update(:metadata, nil, &Util.cast(&1, {:struct, ActionMetadata}))

    struct(__MODULE__, new)
  end

  @doc "Converts the action to a JSON-encodable API payload map."
  @spec to_map(t() | map()) :: map()
  def to_map(%__MODULE__{type: type, metadata: metadata}) do
    %{type: type}
    |> maybe_put_metadata(metadata)
  end

  def to_map(%{type: type} = action) do
    %{type: type}
    |> maybe_put_metadata(Map.get(action, :metadata))
  end

  defp maybe_put_metadata(map, nil), do: map

  defp maybe_put_metadata(map, %ActionMetadata{} = metadata) do
    Map.put(map, :metadata, ActionMetadata.to_map(metadata))
  end

  defp maybe_put_metadata(map, metadata) when is_map(metadata) do
    Map.put(map, :metadata, Map.reject(metadata, fn {_key, value} -> is_nil(value) end))
  end
end
