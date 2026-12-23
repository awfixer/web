defmodule Nostrum.Struct.Guild.Member.Flags do
  @moduledoc """
  Struct representing the flags a guild member can have.
  """
  @moduledoc since: "0.9.1"

  import Bitwise

  defstruct did_rejoin: false,
            completed_onboarding: false,
            bypasses_verification: false,
            started_onboarding: false,
            is_guest: false,
            started_home_actions: false,
            completed_home_actions: false,
            automod_quarantined_username: false,
            dm_settings_upsell_acknowledged: false,
            automod_quarantined_guild_tag: false

  @typedoc "Member has left and rejoined the guild."
  @type did_rejoin :: boolean

  @typedoc "Member has completed onboarding."
  @type completed_onboarding :: boolean

  @typedoc "Member is exempt from guild verification requirements."
  @type bypasses_verification :: boolean

  @typedoc "Member has started onboarding."
  @type started_onboarding :: boolean

  @typedoc "Member is a guest and can only access the voice channel they were invited to."
  @type is_guest :: boolean

  @typedoc "Member has started Server Guide new member actions."
  @type started_home_actions :: boolean

  @typedoc "Member has completed Server Guide new member actions."
  @type completed_home_actions :: boolean

  @typedoc "Member's username, display name, or nickname is blocked by AutoMod."
  @type automod_quarantined_username :: boolean

  @typedoc "Member has dismissed the DM settings upsell."
  @type dm_settings_upsell_acknowledged :: boolean

  @typedoc "Member's guild tag is blocked by AutoMod."
  @type automod_quarantined_guild_tag :: boolean

  @type flags :: %__MODULE__{
          did_rejoin: did_rejoin,
          completed_onboarding: completed_onboarding,
          bypasses_verification: bypasses_verification,
          started_onboarding: started_onboarding,
          is_guest: is_guest,
          started_home_actions: started_home_actions,
          completed_home_actions: completed_home_actions,
          automod_quarantined_username: automod_quarantined_username,
          dm_settings_upsell_acknowledged: dm_settings_upsell_acknowledged,
          automod_quarantined_guild_tag: automod_quarantined_guild_tag
        }

  @type t :: flags

  @automod_quarantined_mask 1 <<< 7 ||| 1 <<< 10

  @flag_values [
    did_rejoin: 1 <<< 0,
    completed_onboarding: 1 <<< 1,
    bypasses_verification: 1 <<< 2,
    started_onboarding: 1 <<< 3,
    is_guest: 1 <<< 4,
    started_home_actions: 1 <<< 5,
    completed_home_actions: 1 <<< 6,
    automod_quarantined_username: 1 <<< 7,
    dm_settings_upsell_acknowledged: 1 <<< 9,
    automod_quarantined_guild_tag: 1 <<< 10
  ]

  @doc """
  Constructs a flag struct based on an integer from the Discord API, normally from `t:Nostrum.Struct.Guild.Member.flags/0`.

  ## Examples

  ```elixir
  iex> Nostrum.Struct.Guild.Member.Flags.from_integer(9)
  %Nostrum.Struct.Guild.Member.Flags{
    did_rejoin: true,
    completed_onboarding: false,
    bypasses_verification: false,
    started_onboarding: true,
    is_guest: false,
    started_home_actions: false,
    completed_home_actions: false,
    automod_quarantined_username: false,
    dm_settings_upsell_acknowledged: false,
    automod_quarantined_guild_tag: false
  }
  ```
  """
  @spec from_integer(integer()) :: t
  def from_integer(flag_value) do
    boolean_list =
      Enum.map(@flag_values, fn {flag, value} ->
        {flag, (flag_value &&& value) == value}
      end)

    struct(__MODULE__, boolean_list)
  end

  @doc """
  Convert a flag struct to an integer value.
  """
  @spec to_integer(t) :: integer()
  def to_integer(flag_struct) do
    booleans =
      flag_struct
      |> Map.from_struct()
      |> Map.to_list()

    Enum.reduce(booleans, 0, fn {flag, enabled}, flag_value ->
      case enabled do
        true -> flag_value ||| @flag_values[flag]
        false -> flag_value
      end
    end)
  end

  @doc """
  Returns true when the member's profile has an AutoMod quarantine flag.

  Accepts either an integer bitfield or a `t:t/0` struct.
  """
  @spec quarantined?(integer() | t) :: boolean()
  def quarantined?(%__MODULE__{} = flags), do: quarantined?(to_integer(flags))

  def quarantined?(flag_value) when is_integer(flag_value) do
    (flag_value &&& @automod_quarantined_mask) != 0
  end

  def quarantined?(_), do: false
end
