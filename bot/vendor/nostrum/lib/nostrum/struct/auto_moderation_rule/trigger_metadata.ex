defmodule Nostrum.Struct.AutoModerationRule.TriggerMetadata do
  @moduledoc """
  Struct representing the metadata of a trigger.
  """
  @moduledoc since: "0.7.0"

  alias Nostrum.Util

  defstruct [
    :keyword_filter,
    :regex_patterns,
    :presets,
    :allow_list,
    :mention_total_limit,
    :mention_raid_protection_enabled
  ]

  @typedoc """
  A list of keyword preset values:

  | value | type | description
  | ---- | ---- | -----------
  | `1` | `PROFANITY` | Words which may be considered profane
  | `2` | `SEXUAL_CONTENT` | Words that refer to sexually explicit behavior or activity
  | `3` | `SLURS` | Personal insults or words that may be considered hate speech
  """
  @type presets :: [1..3]

  @typedoc "Substrings searched for in content (max 1000)."
  @type keyword_filter :: [String.t()]

  @typedoc "Rust-flavored regular expression patterns (max 10, 260 chars each)."
  @type regex_patterns :: [String.t()]

  @typedoc "Substrings that should not trigger the rule (max 100 or 1000)."
  @type allow_list :: [String.t()]

  @typedoc "Maximum unique role and user mentions allowed per message (max 50)."
  @type mention_total_limit :: 1..50

  @typedoc "Whether to automatically detect mention raids."
  @type mention_raid_protection_enabled :: boolean()

  @type t :: %__MODULE__{
          keyword_filter: keyword_filter() | nil,
          regex_patterns: regex_patterns() | nil,
          presets: presets() | nil,
          allow_list: allow_list() | nil,
          mention_total_limit: mention_total_limit() | nil,
          mention_raid_protection_enabled: mention_raid_protection_enabled() | nil
        }

  @doc false
  def to_struct(map) do
    new =
      map
      |> Map.new(fn {k, v} -> {Util.maybe_to_atom(k), v} end)

    struct(__MODULE__, new)
  end

  @doc "Converts the trigger metadata to a JSON-encodable map, dropping nils."
  @spec to_map(t() | map()) :: map()
  def to_map(%__MODULE__{} = metadata), do: metadata |> Map.from_struct() |> to_map()

  def to_map(metadata) when is_map(metadata) do
    Map.reject(metadata, fn {_key, value} -> is_nil(value) end)
  end
end
