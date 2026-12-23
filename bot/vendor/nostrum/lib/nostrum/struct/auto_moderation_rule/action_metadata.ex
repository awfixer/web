defmodule Nostrum.Struct.AutoModerationRule.ActionMetadata do
  @moduledoc """
  Struct representing any additional data used when an action is taken.
  """
  @moduledoc since: "0.7.0"

  alias Nostrum.{Snowflake, Util}

  defstruct [
    :channel_id,
    :duration_seconds,
    :custom_message
  ]

  @typedoc """
  The id of the channel to send an alert message to.

  Associated action: `SEND_ALERT_MESSAGE`.
  """
  @type send_alert_message_metadata :: %__MODULE__{
          channel_id: Snowflake.t()
        }

  @typedoc """
  The number of seconds to timeout the user for,
  has a maximum of 2419200 seconds (4 weeks).

  Associated action: `TIMEOUT`.
  """
  @type timeout_metadata :: %__MODULE__{
          duration_seconds: 1..2_419_200
        }

  @typedoc """
  Additional explanation shown to members when their message is blocked.
  Maximum of 150 characters.

  Associated action: `BLOCK_MESSAGE`.
  """
  @type block_message_metadata :: %__MODULE__{
          custom_message: String.t() | nil
        }

  @typedoc """
  The type of metadata present depends on the action type.

  | field | action type
  | ---- | ----
  | `channel_id` | `SEND_ALERT_MESSAGE`
  | `duration_seconds` | `TIMEOUT`
  | `custom_message` | `BLOCK_MESSAGE`
  """
  @type t ::
          send_alert_message_metadata()
          | timeout_metadata()
          | block_message_metadata()

  @doc false
  def to_struct(map) do
    new =
      map
      |> Map.new(fn {k, v} -> {Util.maybe_to_atom(k), v} end)
      |> Map.update(:channel_id, nil, &Util.cast(&1, Snowflake))

    struct(__MODULE__, new)
  end

  @doc "Converts the action metadata to a JSON-encodable map, dropping nils."
  @spec to_map(t() | map()) :: map()
  def to_map(%__MODULE__{} = metadata), do: metadata |> Map.from_struct() |> to_map()

  def to_map(metadata) when is_map(metadata) do
    Map.reject(metadata, fn {_key, value} -> is_nil(value) end)
  end
end
