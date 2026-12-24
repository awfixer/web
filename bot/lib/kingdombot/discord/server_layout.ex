defmodule Kingdombot.Discord.ServerLayout do
  @moduledoc """
  Hard-coded IDs for the acw.rest Discord server layout and Linked Role rules.

  These IDs are fixed server configuration, not environment-tunable values:
  the Verify category/channel and Verified/Base/Pro/Max roles do not change.
  Discord's Linked Roles rules for those roles are also fixed:

    * Verified: `verified` BOOLEAN_EQUAL `"true"` (active membership)
    * Base: `tier` INTEGER_EQUAL `"1"`
    * Pro: `tier` INTEGER_EQUAL `"2"`
    * Max: `tier` INTEGER_EQUAL `"3"`
  """

  @guild_id 1_536_934_849_368_035_370
  @verify_category_id 1_585_458_999_648_591_983
  @verify_channel_id 1_585_459_001_145_950_298
  @verified_role_id 1_543_709_648_232_775_710
  @base_role_id 1_585_452_384_669_143_090
  @pro_role_id 1_585_452_386_820_956_295
  @max_role_id 1_585_452_388_540_743_720

  @type tier :: :base | :pro | :max

  @spec guild_id() :: integer()
  def guild_id, do: @guild_id

  @spec verify_category_id() :: integer()
  def verify_category_id, do: @verify_category_id

  @spec verify_channel_id() :: integer()
  def verify_channel_id, do: @verify_channel_id

  @spec verified_role_id() :: integer()
  def verified_role_id, do: @verified_role_id

  @spec tier_role_id(tier()) :: integer()
  def tier_role_id(:base), do: @base_role_id
  def tier_role_id(:pro), do: @pro_role_id
  def tier_role_id(:max), do: @max_role_id

  @doc "All tier role IDs in tier order."
  @spec tier_role_ids() :: %{base: integer(), pro: integer(), max: integer()}
  def tier_role_ids do
    %{base: @base_role_id, pro: @pro_role_id, max: @max_role_id}
  end

  @doc "The hard-coded Discord Linked Roles rule for the Verified role."
  @spec verified_rule() :: map()
  def verified_rule do
    %{
      role_id: @verified_role_id,
      role_name: "Verified",
      metadata_key: "verified",
      comparator: :boolean_equal,
      value: "true"
    }
  end

  @doc "The hard-coded Discord Linked Roles rules for Base, Pro, and Max."
  @spec tier_rules() :: [map()]
  def tier_rules do
    [
      %{
        role_id: @base_role_id,
        role_name: "Base",
        metadata_key: "tier",
        comparator: :integer_equal,
        value: "1"
      },
      %{
        role_id: @pro_role_id,
        role_name: "Pro",
        metadata_key: "tier",
        comparator: :integer_equal,
        value: "2"
      },
      %{
        role_id: @max_role_id,
        role_name: "Max",
        metadata_key: "tier",
        comparator: :integer_equal,
        value: "3"
      }
    ]
  end
end
