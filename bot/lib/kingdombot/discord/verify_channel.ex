defmodule Kingdombot.Discord.VerifyChannel do
  @moduledoc """
  The hard-coded Verify channel in the hard-coded Verify category.

  The channel/category IDs live in `Kingdombot.Discord.ServerLayout`; this
  module builds the verification embed and ensures it stays posted in the
  channel on gateway READY/startup catch-up.
  """

  require Logger

  alias Kingdombot.Discord.{DiscordApi, ServerLayout}

  @embed_title "Verify"
  @embed_marker "Server access is limited to paying acw.rest subscribers"
  @history_limit 50

  @spec category_id() :: integer()
  def category_id, do: ServerLayout.verify_category_id()

  @spec channel_id() :: integer()
  def channel_id, do: ServerLayout.verify_channel_id()

  @doc "The verification instructions embed posted in the Verify channel."
  @spec embed() :: map()
  def embed do
    %{
      title: @embed_title,
      url: "https://verify.acw.rest/?utm_source=discord&utm_medium=verify_channel",
      description:
        "**#{@embed_marker}.**\n\n" <>
          "**1. Link Discord**\n" <>
          "Sign in at [acw.rest](https://acw.rest) and connect Discord on [Connections](https://dash.acw.rest/connections).\n\n" <>
          "**2. Have an active subscription**\n" <>
          "Check or start a Base, Pro, or Max plan on [Subscriptions](https://dash.acw.rest/subscriptions).\n\n" <>
          "**3. Authorize verification**\n" <>
          "Open the **Linked Role** in Discord or continue at [verify.acw.rest](https://verify.acw.rest/?utm_source=discord&utm_medium=verify_channel) and approve verification. Discord grants your **Verified** and tier roles automatically.",
      footer: %{text: "acw.rest / verify"}
    }
  end

  @doc "The message payload containing the verification embed."
  @spec message_payload() :: map()
  def message_payload do
    %{embeds: [embed()], allowed_mentions: :none}
  end

  @doc """
  Ensures the verification embed exists in the Verify channel.

  Checks recent channel history first so restarts/failover do not duplicate it.
  """
  @spec ensure_embed(keyword()) :: {:ok, :sent | :exists} | {:error, term()}
  def ensure_embed(opts \\ []) do
    api = Keyword.get(opts, :api, Application.get_env(:kingdombot, :discord_api, DiscordApi))
    bot_user_id = Keyword.get(opts, :bot_user_id)

    if is_integer(bot_user_id) do
      do_ensure_embed(api, bot_user_id)
    else
      Logger.warning("Skipping Verify channel embed: bot user ID is unavailable")
      {:error, :missing_bot_user_id}
    end
  end

  defp do_ensure_embed(api, bot_user_id) do
    case api.get_channel_messages(channel_id(), @history_limit) do
      {:ok, messages} when is_list(messages) ->
        if Enum.any?(messages, &verify_embed_message?(&1, bot_user_id)) do
          {:ok, :exists}
        else
          send_embed(api)
        end

      {:error, reason} ->
        Logger.warning("Could not check Verify channel history: #{inspect(reason)}")
        {:error, reason}

      other ->
        Logger.warning("Could not check Verify channel history: #{inspect(other)}")
        {:error, other}
    end
  end

  defp send_embed(api) do
    case api.create_message(channel_id(), message_payload()) do
      {:ok, _message} ->
        Logger.info("Posted Verify channel embed in channel #{channel_id()}")
        {:ok, :sent}

      {:error, reason} ->
        Logger.error("Failed to post Verify channel embed: #{inspect(reason)}")
        {:error, reason}

      other ->
        Logger.error("Failed to post Verify channel embed: #{inspect(other)}")
        {:error, other}
    end
  end

  defp verify_embed_message?(%Nostrum.Struct.Message{author: author, embeds: embeds}, bot_user_id) do
    author_id = author_id(author)
    author_id == bot_user_id and has_verify_embed?(embeds)
  end

  defp verify_embed_message?(_message, _bot_user_id), do: false

  defp has_verify_embed?(embeds) when is_list(embeds) do
    Enum.any?(embeds, fn
      %{title: @embed_title, description: description} when is_binary(description) ->
        marker_present?(description)

      %{"title" => @embed_title, "description" => description} when is_binary(description) ->
        marker_present?(description)

      _other ->
        false
    end)
  end

  defp has_verify_embed?(_embeds), do: false

  # Live embeds may emphasize acw.rest with markdown, so compare the text with
  # emphasis markers stripped.
  defp marker_present?(description) do
    normalized = String.replace(description, ~r/[*_`~]/, "")
    String.contains?(normalized, @embed_marker)
  end

  defp author_id(%{id: id}) when is_integer(id), do: id
  defp author_id(_author), do: nil
end
