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
