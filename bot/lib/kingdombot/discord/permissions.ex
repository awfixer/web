defmodule Kingdombot.Discord.Permissions do
  @moduledoc """
  Discord guild role permissions and common permission presets.

  The permission list and bit values mirror Discord's permissions reference:
  https://docs.discord.com/developers/topics/permissions#permissions-bitwise-permission-flags
  """

  import Bitwise

  @permissions [
    %{
      key: "CREATE_INSTANT_INVITE",
      bit: 0,
      label: "Create Invite",
      description: "Create instant invites"
    },
    %{
      key: "KICK_MEMBERS",
      bit: 1,
      label: "Kick Members",
      description: "Remove members from the server"
    },
    %{key: "BAN_MEMBERS", bit: 2, label: "Ban Members", description: "Permanently ban members"},
    %{
      key: "ADMINISTRATOR",
      bit: 3,
      label: "Administrator",
      description: "All permissions and bypass channel overwrites"
    },
    %{
      key: "MANAGE_CHANNELS",
      bit: 4,
      label: "Manage Channels",
      description: "Create, edit, and delete channels"
    },
    %{
      key: "MANAGE_GUILD",
      bit: 5,
      label: "Manage Server",
      description: "Edit server settings and view audit log"
    },
    %{
      key: "ADD_REACTIONS",
      bit: 6,
      label: "Add Reactions",
      description: "Add new reactions to messages"
    },
    %{
      key: "VIEW_AUDIT_LOG",
      bit: 7,
      label: "View Audit Log",
      description: "View the server audit log"
    },
    %{
      key: "PRIORITY_SPEAKER",
      bit: 8,
      label: "Priority Speaker",
      description: "Use priority speaker in voice channels"
    },
    %{
      key: "STREAM",
      bit: 9,
      label: "Video",
      description: "Go live or share screen in voice/stage"
    },
    %{
      key: "VIEW_CHANNEL",
      bit: 10,
      label: "View Channels",
      description: "View channels and read message history"
    },
    %{
      key: "SEND_MESSAGES",
      bit: 11,
      label: "Send Messages",
      description: "Send messages in channels"
    },
    %{
      key: "SEND_TTS_MESSAGES",
      bit: 12,
      label: "Send TTS Messages",
      description: "Send /tts messages"
    },
    %{
      key: "MANAGE_MESSAGES",
      bit: 13,
      label: "Manage Messages",
      description: "Delete messages from other users"
    },
    %{
      key: "EMBED_LINKS",
      bit: 14,
      label: "Embed Links",
      description: "Auto-embed links in messages"
    },
    %{
      key: "ATTACH_FILES",
      bit: 15,
      label: "Attach Files",
      description: "Upload images and files"
    },
    %{
      key: "READ_MESSAGE_HISTORY",
      bit: 16,
      label: "Read Message History",
      description: "Read older messages in channels"
    },
    %{
      key: "MENTION_EVERYONE",
      bit: 17,
      label: "Mention Everyone",
      description: "Use @everyone and @here mentions"
    },
    %{
      key: "USE_EXTERNAL_EMOJIS",
      bit: 18,
      label: "Use External Emoji",
      description: "Use custom emojis from other servers"
    },
    %{
      key: "VIEW_GUILD_INSIGHTS",
      bit: 19,
      label: "View Server Insights",
      description: "View server insights"
    },
    %{key: "CONNECT", bit: 20, label: "Connect", description: "Join voice channels"},
    %{key: "SPEAK", bit: 21, label: "Speak", description: "Speak in voice channels"},
    %{
      key: "MUTE_MEMBERS",
      bit: 22,
      label: "Mute Members",
      description: "Mute members in voice channels"
    },
    %{
      key: "DEAFEN_MEMBERS",
      bit: 23,
      label: "Deafen Members",
      description: "Deafen members in voice channels"
    },
    %{
      key: "MOVE_MEMBERS",
      bit: 24,
      label: "Move Members",
      description: "Move members between voice channels"
    },
    %{
      key: "USE_VAD",
      bit: 25,
      label: "Use Voice Activity",
      description: "Use voice-activity detection"
    },
    %{
      key: "CHANGE_NICKNAME",
      bit: 26,
      label: "Change Nickname",
      description: "Change your own nickname"
    },
    %{
      key: "MANAGE_NICKNAMES",
      bit: 27,
      label: "Manage Nicknames",
      description: "Change other members' nicknames"
    },
    %{
      key: "MANAGE_ROLES",
      bit: 28,
      label: "Manage Roles",
      description: "Create, edit, and manage roles"
    },
    %{
      key: "MANAGE_WEBHOOKS",
      bit: 29,
      label: "Manage Webhooks",
      description: "Create, edit, and delete webhooks"
    },
    %{
      key: "MANAGE_GUILD_EXPRESSIONS",
      bit: 30,
      label: "Manage Expressions",
      description: "Manage emojis, stickers, and soundboard sounds"
    },
    %{
      key: "USE_APPLICATION_COMMANDS",
      bit: 31,
      label: "Use Application Commands",
      description: "Use slash commands and context menus"
    },
    %{
      key: "REQUEST_TO_SPEAK",
      bit: 32,
      label: "Request to Speak",
      description: "Request to speak in stage channels"
    },
    %{
      key: "MANAGE_EVENTS",
      bit: 33,
      label: "Manage Events",
      description: "Edit and delete scheduled events"
    },
    %{
      key: "MANAGE_THREADS",
      bit: 34,
      label: "Manage Threads",
      description: "Delete/archive threads and view private threads"
    },
    %{
      key: "CREATE_PUBLIC_THREADS",
      bit: 35,
      label: "Create Public Threads",
      description: "Create public and announcement threads"
    },
    %{
      key: "CREATE_PRIVATE_THREADS",
      bit: 36,
      label: "Create Private Threads",
      description: "Create private threads"
    },
    %{
      key: "USE_EXTERNAL_STICKERS",
      bit: 37,
      label: "Use External Stickers",
      description: "Use custom stickers from other servers"
    },
    %{
      key: "SEND_MESSAGES_IN_THREADS",
      bit: 38,
      label: "Send Messages in Threads",
      description: "Send messages in threads"
    },
    %{
      key: "USE_EMBEDDED_ACTIVITIES",
      bit: 39,
      label: "Use Activities",
      description: "Use embedded activities"
    },
    %{
      key: "MODERATE_MEMBERS",
      bit: 40,
      label: "Timeout Members",
      description: "Timeout (moderate) members"
    },
    %{
      key: "VIEW_CREATOR_MONETIZATION_ANALYTICS",
      bit: 41,
      label: "Creator Monetization Analytics",
      description: "View role subscription insights"
    },
    %{
      key: "USE_SOUNDBOARD",
      bit: 42,
      label: "Use Soundboard",
      description: "Use soundboard in voice channels"
    },
    %{
      key: "CREATE_GUILD_EXPRESSIONS",
      bit: 43,
      label: "Create Expressions",
      description: "Create emojis, stickers, and soundboard sounds"
    },
    %{
      key: "CREATE_EVENTS",
      bit: 44,
      label: "Create Events",
      description: "Create scheduled events"
    },
    %{
      key: "USE_EXTERNAL_SOUNDS",
      bit: 45,
      label: "Use External Sounds",
      description: "Use custom soundboard sounds from other servers"
    },
    %{
      key: "SEND_VOICE_MESSAGES",
      bit: 46,
      label: "Send Voice Messages",
      description: "Send voice messages"
    },
    %{
      key: "SET_VOICE_CHANNEL_STATUS",
      bit: 48,
      label: "Set Voice Channel Status",
      description: "Set the status of voice channels"
    },
    %{key: "SEND_POLLS", bit: 49, label: "Send Polls", description: "Send polls"},
    %{
      key: "USE_EXTERNAL_APPS",
      bit: 50,
      label: "Use External Apps",
      description: "Allow user-installed apps to send public responses"
    },
    %{
      key: "PIN_MESSAGES",
      bit: 51,
      label: "Pin Messages",
      description: "Pin and unpin messages"
    },
    %{
      key: "BYPASS_SLOWMODE",
      bit: 52,
      label: "Bypass Slowmode",
      description: "Bypass slowmode restrictions"
    }
  ]

  @member_keys [
    "VIEW_CHANNEL",
    "SEND_MESSAGES",
    "SEND_MESSAGES_IN_THREADS",
    "READ_MESSAGE_HISTORY",
    "ADD_REACTIONS",
    "EMBED_LINKS",
    "ATTACH_FILES",
    "USE_EXTERNAL_EMOJIS",
    "USE_EXTERNAL_STICKERS",
    "USE_APPLICATION_COMMANDS",
    "CHANGE_NICKNAME",
    "CONNECT",
    "SPEAK",
    "USE_VAD",
    "SEND_POLLS"
  ]

  @moderator_keys @member_keys ++
                    [
                      "KICK_MEMBERS",
                      "MANAGE_MESSAGES",
                      "MODERATE_MEMBERS",
                      "MUTE_MEMBERS",
                      "DEAFEN_MEMBERS",
                      "MOVE_MEMBERS",
                      "MANAGE_NICKNAMES",
                      "VIEW_AUDIT_LOG",
                      "PIN_MESSAGES",
                      "MANAGE_THREADS",
                      "PRIORITY_SPEAKER",
                      "REQUEST_TO_SPEAK"
                    ]

  @presets [
    %{
      key: "preset_member",
      label: "Member preset",
      description: "Common permissions for regular members",
      keys: @member_keys
    },
    %{
      key: "preset_moderator",
      label: "Moderator preset",
      description: "Member preset plus moderation tools",
      keys: @moderator_keys
    },
    %{
      key: "preset_administrator",
      label: "Administrator preset",
      description: "All permissions and bypass channel overwrites",
      keys: ["ADMINISTRATOR"]
    }
  ]

  @groups [
    %{
      custom_id: "permissions_1",
      label: "Permissions 1/3: Presets & General",
      description: "Pick a preset at the top and/or individual general permissions.",
      preset_keys: ["preset_member", "preset_moderator", "preset_administrator"],
      permission_keys: [
        "CREATE_INSTANT_INVITE",
        "VIEW_CHANNEL",
        "SEND_MESSAGES",
        "SEND_MESSAGES_IN_THREADS",
        "EMBED_LINKS",
        "ATTACH_FILES",
        "READ_MESSAGE_HISTORY",
        "ADD_REACTIONS",
        "USE_EXTERNAL_EMOJIS",
        "USE_EXTERNAL_STICKERS",
        "SEND_TTS_MESSAGES",
        "MENTION_EVERYONE",
        "USE_APPLICATION_COMMANDS",
        "SEND_POLLS",
        "SEND_VOICE_MESSAGES",
        "CHANGE_NICKNAME",
        "PIN_MESSAGES",
        "BYPASS_SLOWMODE",
        "MANAGE_MESSAGES",
        "MANAGE_CHANNELS",
        "MANAGE_GUILD",
        "VIEW_AUDIT_LOG"
      ]
    },
    %{
      custom_id: "permissions_2",
      label: "Permissions 2/3: Voice, Threads & Management",
      description: "Additional voice, thread, expression, and management permissions.",
      preset_keys: [],
      permission_keys: [
        "CONNECT",
        "SPEAK",
        "STREAM",
        "USE_VAD",
        "PRIORITY_SPEAKER",
        "REQUEST_TO_SPEAK",
        "MUTE_MEMBERS",
        "DEAFEN_MEMBERS",
        "MOVE_MEMBERS",
        "USE_SOUNDBOARD",
        "USE_EXTERNAL_SOUNDS",
        "SET_VOICE_CHANNEL_STATUS",
        "USE_EMBEDDED_ACTIVITIES",
        "CREATE_PUBLIC_THREADS",
        "CREATE_PRIVATE_THREADS",
        "MANAGE_THREADS",
        "MANAGE_ROLES",
        "MANAGE_NICKNAMES",
        "MANAGE_WEBHOOKS",
        "MANAGE_GUILD_EXPRESSIONS",
        "CREATE_GUILD_EXPRESSIONS",
        "MANAGE_EVENTS",
        "CREATE_EVENTS",
        "VIEW_GUILD_INSIGHTS",
        "USE_EXTERNAL_APPS"
      ]
    },
    %{
      custom_id: "permissions_3",
      label: "Permissions 3/3: Moderation & Advanced",
      description: "Moderation and advanced permissions. Leave all pickers empty for none.",
      preset_keys: [],
      permission_keys: [
        "KICK_MEMBERS",
        "BAN_MEMBERS",
        "MODERATE_MEMBERS",
        "ADMINISTRATOR",
        "VIEW_CREATOR_MONETIZATION_ANALYTICS"
      ]
    }
  ]

  @by_key Map.new(@permissions, &{&1.key, &1})
  @presets_by_key Map.new(@presets, &{&1.key, &1})

  @doc "Returns every Discord guild permission with its bit and display text."
  @spec all() :: [map()]
  def all, do: @permissions

  @doc "Returns the common permission presets shown at the top of the picker."
  @spec presets() :: [map()]
  def presets, do: @presets

  @doc "Returns the modal permission groups, including the preset group."
  @spec groups() :: [map()]
  def groups, do: @groups

  @doc "Looks up a permission by its Discord key (for example, `MANAGE_ROLES`)."
  @spec get(String.t()) :: map() | nil
  def get(key), do: Map.get(@by_key, key)

  @doc "Looks up a preset by its modal option value (for example, `preset_member`)."
  @spec get_preset(String.t()) :: map() | nil
  def get_preset(key), do: Map.get(@presets_by_key, key)

  @doc "Returns the option value used for a permission key."
  @spec permission_value(String.t()) :: String.t()
  def permission_value(key), do: key

  @doc "Returns the permission integer for a permission key or preset value."
  @spec value_to_bit(String.t()) :: non_neg_integer()
  def value_to_bit(value) do
    case get(value) do
      %{bit: bit} ->
        bsl(1, bit)

      nil ->
        case get_preset(value) do
          %{keys: keys} -> keys_mask(keys)
          nil -> 0
        end
    end
  end

  @doc "Combines selected permission keys and/or preset values into a bitmask."
  @spec bitmask([String.t()]) :: non_neg_integer()
  def bitmask(values) when is_list(values) do
    Enum.reduce(values, 0, fn value, mask ->
      bor(mask, value_to_bit(value))
    end)
  end

  @doc "Returns the display labels for the permissions present in a bitmask."
  @spec labels_for_mask(non_neg_integer()) :: [String.t()]
  def labels_for_mask(mask) when is_integer(mask) do
    Enum.flat_map(@permissions, fn %{bit: bit, label: label} ->
      if band(mask, bsl(1, bit)) != 0, do: [label], else: []
    end)
  end

  @doc "Returns the bitwise OR of the given permission keys."
  @spec keys_mask([String.t()]) :: non_neg_integer()
  def keys_mask(keys) when is_list(keys) do
    Enum.reduce(keys, 0, fn key, mask ->
      case get(key) do
        %{bit: bit} -> bor(mask, bsl(1, bit))
        nil -> mask
      end
    end)
  end

  @doc """
  Returns the select-menu options for one modal permission group.
  Presets are placed first in the first group.
  """
  @spec options_for_group(map()) :: [map()]
  def options_for_group(%{preset_keys: preset_keys, permission_keys: permission_keys}) do
    preset_options =
      Enum.map(preset_keys, fn key ->
        preset = get_preset(key)

        %{
          label: preset.label,
          value: preset.key
        }
      end)

    permission_options =
      Enum.map(permission_keys, fn key ->
        permission = get(key)

        %{
          label: permission.label,
          value: permission.key
        }
      end)

    preset_options ++ permission_options
  end
end
