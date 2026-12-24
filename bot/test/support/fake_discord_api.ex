defmodule Kingdombot.TestDiscordApi do
  @moduledoc false

  # Process-local fake for `Kingdombot.Discord.DiscordApi`. Safe for async tests
  # because all role command and enforcer calls run in the test process.
  def reset do
    Process.put(__MODULE__, %{})
    Process.put({__MODULE__, :calls}, [])
    :ok
  end

  def configure(opts) when is_list(opts) do
    handlers = Process.get(__MODULE__, %{})
    Process.put(__MODULE__, Map.merge(handlers, Map.new(opts)))
    :ok
  end

  def calls do
    {__MODULE__, :calls}
    |> Process.get([])
    |> Enum.reverse()
  end

  def create_role(guild_id, options, reason) do
    invoke(:create_role, [guild_id, options, reason])
  end

  def get_roles(guild_id) do
    invoke(:get_roles, [guild_id])
  end

  def get_member(guild_id, user_id) do
    invoke(:get_member, [guild_id, user_id])
  end

  def get_user(user_id) do
    invoke(:get_user, [user_id])
  end

  def create_message(channel_id, options) do
    invoke(:create_message, [channel_id, options])
  end

  def send_dm(user_id, content) do
    invoke(:send_dm, [user_id, content])
  end

  def list_guild_members(guild_id, limit) do
    invoke(:list_guild_members, [guild_id, limit])
  end

  def get_channel_messages(channel_id, limit) do
    invoke(:get_channel_messages, [channel_id, limit])
  end

  def get_channel_messages_page(channel_id, limit, before_id) do
    invoke(:get_channel_messages_page, [channel_id, limit, before_id])
  end

  def delete_message(channel_id, message_id) do
    invoke(:delete_message, [channel_id, message_id])
  end

  def ban_member(guild_id, user_id, reason) do
    invoke(:ban_member, [guild_id, user_id, reason])
  end

  def add_member_role(guild_id, user_id, role_id, reason) do
    invoke(:add_member_role, [guild_id, user_id, role_id, reason])
  end

  def remove_member_role(guild_id, user_id, role_id, reason) do
    invoke(:remove_member_role, [guild_id, user_id, role_id, reason])
  end

  def search_members(guild_id, query) do
    invoke(:search_members, [guild_id, query])
  end

  def get_auto_moderation_rules(guild_id) do
    invoke(:get_auto_moderation_rules, [guild_id])
  end

  def modify_role(guild_id, role_id, options, reason) do
    invoke(:modify_role, [guild_id, role_id, options, reason])
  end

  def get_auto_moderation_rule(guild_id, rule_id) do
    invoke(:get_auto_moderation_rule, [guild_id, rule_id])
  end

  def create_auto_moderation_rule(guild_id, options, reason) do
    invoke(:create_auto_moderation_rule, [guild_id, options, reason])
  end

  def modify_auto_moderation_rule(guild_id, rule_id, options, reason) do
    invoke(:modify_auto_moderation_rule, [guild_id, rule_id, options, reason])
  end

  def delete_auto_moderation_rule(guild_id, rule_id, reason) do
    invoke(:delete_auto_moderation_rule, [guild_id, rule_id, reason])
  end

  def modify_member(guild_id, user_id, options, reason) do
    invoke(:modify_member, [guild_id, user_id, options, reason])
  end

  def timeout_member(guild_id, user_id, duration_or_until, reason) do
    invoke(:timeout_member, [guild_id, user_id, duration_or_until, reason])
  end

  def remove_timeout(guild_id, user_id, reason) do
    invoke(:remove_timeout, [guild_id, user_id, reason])
  end

  def kick_member(guild_id, user_id, reason) do
    invoke(:kick_member, [guild_id, user_id, reason])
  end

  def get_guild_channels(guild_id) do
    invoke(:get_guild_channels, [guild_id])
  end

  def edit_channel_permissions(channel_id, overwrite_id, permission_info, reason) do
    invoke(:edit_channel_permissions, [channel_id, overwrite_id, permission_info, reason])
  end

  def delete_channel_permissions(channel_id, overwrite_id, reason) do
    invoke(:delete_channel_permissions, [channel_id, overwrite_id, reason])
  end

  def bulk_delete_messages(channel_id, message_ids) do
    invoke(:bulk_delete_messages, [channel_id, message_ids])
  end

  defp invoke(key, args) do
    calls = Process.get({__MODULE__, :calls}, [])
    Process.put({__MODULE__, :calls}, [{key, args} | calls])

    handlers = Process.get(__MODULE__, %{})

    case Map.fetch(handlers, key) do
      {:ok, handler} when is_function(handler) ->
        apply(handler, args)

      {:ok, value} ->
        value

      :error ->
        raise "Unconfigured fake Discord API call: #{inspect({key, args})}"
    end
  end
end
