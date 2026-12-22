defmodule Kingdombot.Discord.AutoResponder do
  @moduledoc """
  Decides whether an incoming Discord message should receive an automatic
  response from `Kingdombot.Discord.Triggers`.

  By default it responds in any channel of the configured guild. Set
  `DISCORD_TRIGGER_CHANNEL_ID` (or a comma-separated
  `DISCORD_TRIGGER_CHANNEL_IDS`) to limit automatic responses to specific
  channel IDs. Bot authors, webhooks, direct messages, and messages from other
  guilds are ignored.
  """

  alias Kingdombot.Discord.Triggers

  @spec handle_message(Nostrum.Struct.Message.t(), keyword()) ::
          {:reply, integer(), String.t()} | :ignore
  def handle_message(%Nostrum.Struct.Message{} = message, opts \\ []) do
    with true <- eligible_message?(message),
         true <- allowed_guild?(message, opts),
         true <- allowed_channel?(message, opts),
         {:ok, %{response: response}} <- Triggers.response_for(message.content) do
      {:reply, message.channel_id, response}
    else
      _ -> :ignore
    end
  end

  defp eligible_message?(%{author: %{bot: true}}), do: false
  defp eligible_message?(%{author: nil}), do: false
  defp eligible_message?(%{webhook_id: webhook_id}) when not is_nil(webhook_id), do: false
  defp eligible_message?(%{guild_id: nil}), do: false

  defp eligible_message?(%{content: content})
       when is_binary(content) and byte_size(content) > 0,
       do: true

  defp eligible_message?(_message), do: false

  defp allowed_guild?(message, opts) do
    configured_guild_id =
      opts
      |> Keyword.get_lazy(:guild_id, fn ->
        Application.get_env(:kingdombot, :discord_guild_id)
      end)
      |> parse_ids()
      |> List.first()

    is_nil(configured_guild_id) or message.guild_id == configured_guild_id
  end

  defp allowed_channel?(message, opts) do
    configured_channel_ids =
      opts
      |> Keyword.get_lazy(:channel_ids, fn ->
        Application.get_env(:kingdombot, :discord_trigger_channel_ids)
      end)
      |> parse_ids()

    configured_channel_ids == [] or message.channel_id in configured_channel_ids
  end

  defp parse_ids(nil), do: []
  defp parse_ids(value) when is_integer(value), do: [value]
  defp parse_ids(value) when is_list(value), do: Enum.flat_map(value, &parse_ids/1)

  defp parse_ids(value) when is_binary(value) do
    value
    |> String.split(",", trim: true)
    |> Enum.flat_map(fn part ->
      case Integer.parse(String.trim(part)) do
        {id, ""} -> [id]
        _ -> []
      end
    end)
  end

  defp parse_ids(_value), do: []
end
