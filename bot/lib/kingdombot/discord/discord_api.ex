defmodule Kingdombot.Discord.DiscordApi do
  @moduledoc """
  Small wrapper around the Discord REST calls used by role management.

  Keeping these calls behind a small module lets role commands and sticky-role
  enforcement be tested without a live Discord connection. Every call is
  wrapped in OpenTelemetry spans with Sentry breadcrumbs and metrics.
  """

  alias Kingdombot.Discord.Ids
  alias Nostrum.Api
  alias Nostrum.Struct.Guild.Member
  alias Nostrum.Struct.Guild.Role

  @type search_member :: %{
          user_id: integer() | nil,
          username: String.t() | nil,
          global_name: String.t() | nil,
          nick: String.t() | nil,
          discriminator: String.t() | nil,
          roles: [integer()]
        }

  @spec create_role(integer(), map(), String.t() | nil) ::
          {:ok, Role.t()} | {:error, term()}
  def create_role(guild_id, options, reason \\ nil) do
    traced_api("create_role", %{guild_id: guild_id}, fn ->
      Api.Guild.create_role(guild_id, options, reason)
    end)
  end

  @spec get_roles(integer()) :: {:ok, [Role.t()]} | {:error, term()}
  def get_roles(guild_id) do
    traced_api("get_roles", %{guild_id: guild_id}, fn ->
      Api.Guild.roles(guild_id)
    end)
  end

  @spec get_member(integer(), integer()) :: {:ok, Member.t()} | {:error, term()}
  def get_member(guild_id, user_id) do
    traced_api("get_member", %{guild_id: guild_id, user_id: user_id}, fn ->
      Api.Guild.member(guild_id, user_id)
    end)
  end

  @spec get_user(integer()) :: {:ok, Nostrum.Struct.User.t()} | {:error, term()}
  def get_user(user_id) do
    traced_api("get_user", %{user_id: user_id}, fn ->
      Api.User.get(user_id)
    end)
  end

  @doc "Creates a message in a channel (supports Components V2 payloads)."
  @spec create_message(integer(), map()) ::
          {:ok, Nostrum.Struct.Message.t()} | {:error, term()}
  def create_message(channel_id, options) when is_integer(channel_id) and is_map(options) do
    traced_api("create_message", %{channel_id: channel_id}, fn ->
      Api.Message.create(channel_id, options)
    end)
  end

  @doc "Fetches recent messages from a channel."
  @spec get_channel_messages(integer(), pos_integer()) ::
          {:ok, [Nostrum.Struct.Message.t()]} | {:error, term()}
  def get_channel_messages(channel_id, limit \\ 100)
      when is_integer(channel_id) and is_integer(limit) and limit > 0 do
    traced_api("get_channel_messages", %{channel_id: channel_id}, fn ->
      Api.Channel.messages(channel_id, limit)
    end)
  end

  @doc "Fetches one page of channel messages, optionally before a message ID."
  @spec get_channel_messages_page(integer(), pos_integer(), integer() | nil) ::
          {:ok, [Nostrum.Struct.Message.t()]} | {:error, term()}
  def get_channel_messages_page(channel_id, limit \\ 100, before_message_id \\ nil)
      when is_integer(channel_id) and is_integer(limit) and limit > 0 do
    traced_api("get_channel_messages_page", %{channel_id: channel_id}, fn ->
      locator =
        if is_integer(before_message_id) and before_message_id > 0 do
          {:before, before_message_id}
        else
          {}
        end

      Api.Channel.messages_call(channel_id, limit, locator)
    end)
  end

  @doc "Deletes a single message."
  @spec delete_message(integer(), integer()) :: :ok | {:error, term()}
  def delete_message(channel_id, message_id)
      when is_integer(channel_id) and is_integer(message_id) do
    traced_api("delete_message", %{channel_id: channel_id}, fn ->
      case Api.Message.delete(channel_id, message_id) do
        {:ok} -> :ok
        {:ok, _body} -> :ok
        {:error, _reason} = error -> error
      end
    end)
  end

  @doc "Bans a user from a guild."
  @spec ban_member(integer(), integer(), String.t() | nil) :: :ok | {:error, term()}
  def ban_member(guild_id, user_id, reason \\ nil)
      when is_integer(guild_id) and is_integer(user_id) do
    traced_api("ban_member", %{guild_id: guild_id, user_id: user_id}, fn ->
      case Api.Guild.ban_member(guild_id, user_id, 0, reason) do
        {:ok} -> :ok
        {:ok, _body} -> :ok
        {:error, _reason} = error -> error
      end
    end)
  end

  @spec add_member_role(integer(), integer(), integer(), String.t() | nil) ::
          :ok | {:error, term()}
  def add_member_role(guild_id, user_id, role_id, reason \\ nil) do
    traced_api(
      "add_member_role",
      %{guild_id: guild_id, user_id: user_id, role_id: role_id},
      fn ->
        case Api.Guild.add_member_role(guild_id, user_id, role_id, reason) do
          {:ok} -> :ok
          {:ok, _body} -> :ok
          {:error, _reason} = error -> error
        end
      end
    )
  end

  @spec remove_member_role(integer(), integer(), integer(), String.t() | nil) ::
          :ok | {:error, term()}
  def remove_member_role(guild_id, user_id, role_id, reason \\ nil) do
    traced_api(
      "remove_member_role",
      %{guild_id: guild_id, user_id: user_id, role_id: role_id},
      fn ->
        case Api.Guild.remove_member_role(guild_id, user_id, role_id, reason) do
          {:ok} -> :ok
          {:ok, _body} -> :ok
          {:error, _reason} = error -> error
        end
      end
    )
  end

  @doc "Edits the original (deferred) response for an interaction."
  @spec edit_interaction_response(String.t() | integer(), String.t(), String.t() | map()) ::
          :ok | {:error, term()}
  def edit_interaction_response(application_id, interaction_token, content)
      when is_binary(content) do
    edit_interaction_response(application_id, interaction_token, %{content: content, flags: 64})
  end

  def edit_interaction_response(application_id, interaction_token, payload)
      when is_map(payload) do
    traced_api("edit_interaction_response", %{}, fn ->
      case Api.Interaction.edit_response(application_id, interaction_token, payload) do
        {:ok, _message} -> :ok
        {:ok} -> :ok
        {:error, _reason} = error -> error
      end
    end)
  end

  @doc "Deletes the original (deferred) interaction response."
  @spec delete_interaction_response(String.t() | integer(), String.t()) ::
          :ok | {:error, term()}
  def delete_interaction_response(application_id, interaction_token) do
    traced_api("delete_interaction_response", %{}, fn ->
      case Api.Interaction.delete_response(application_id, interaction_token) do
        {:ok, _message} -> :ok
        {:ok} -> :ok
        {:error, _reason} = error -> error
      end
    end)
  end

  @doc "Sends an interaction follow-up message (used after deleting a public deferral)."
  @spec create_interaction_followup(String.t() | integer(), String.t(), map()) ::
          :ok | {:error, term()}
  def create_interaction_followup(application_id, interaction_token, payload)
      when is_map(payload) do
    traced_api("create_interaction_followup", %{}, fn ->
      case Api.Interaction.create_followup_message(application_id, interaction_token, payload) do
        {:ok, _message} -> :ok
        {:error, _reason} = error -> error
      end
    end)
  end

  @doc """
  Searches guild members by username or nickname prefix via Discord's
  `GET /guilds/{guild.id}/members/search` endpoint.
  """
  @spec search_members(integer(), String.t()) :: {:ok, [search_member()]} | {:error, term()}
  def search_members(guild_id, query) do
    traced_api("search_members", %{guild_id: guild_id}, fn ->
      route = "/guilds/#{guild_id}/members/search"
      params = [query: query, limit: 10]

      case Api.request(:get, route, "", params) do
        {:ok, body} when is_binary(body) ->
          decode_search_results(body)

        {:ok, body} when is_list(body) ->
          {:ok, Enum.map(body, &normalize_member/1)}

        {:error, _reason} = error ->
          error

        other ->
          {:error, other}
      end
    end)
  end

  defp traced_api(operation, meta, fun) when is_binary(operation) and is_map(meta) do
    meta =
      meta
      |> Enum.reject(fn {_key, value} -> is_nil(value) end)
      |> Map.new()

    span_attrs =
      meta
      |> Map.new(fn {key, value} -> {"discord.#{key}", value} end)
      |> Map.put("discord.api.operation", operation)

    Kingdombot.Sentry.add_breadcrumb(
      "discord.api",
      "Discord API: #{operation}",
      Map.put(meta, :operation, operation)
    )

    started_at = System.monotonic_time(:millisecond)

    result =
      Kingdombot.Sentry.span("discord.api.#{operation}", span_attrs, fn ->
        result = fun.()
        outcome = api_outcome(result)

        OpenTelemetry.Tracer.set_attribute("discord.api.outcome", outcome)

        if outcome != "success" do
          OpenTelemetry.Tracer.set_status(OpenTelemetry.status(:error, api_error_summary(result)))
        end

        result
      end)

    duration_ms = System.monotonic_time(:millisecond) - started_at
    outcome = api_outcome(result)
    metric_attrs = Map.merge(meta, %{operation: operation, outcome: outcome})

    Kingdombot.Sentry.count("discord.api.calls", metric_attrs)

    Kingdombot.Sentry.distribution(
      "discord.api.duration",
      duration_ms,
      metric_attrs,
      "millisecond"
    )

    if outcome != "success" do
      Kingdombot.Sentry.add_breadcrumb(
        "discord.api",
        "Discord API #{operation} failed",
        Map.merge(meta, %{operation: operation, error: api_error_summary(result)}),
        :warning
      )
    end

    result
  end

  defp api_outcome(:ok), do: "success"
  defp api_outcome({:ok, _value}), do: "success"
  defp api_outcome({:error, _reason}), do: "error"
  defp api_outcome(_other), do: "unexpected"

  defp api_error_summary(
         {:error, %Nostrum.Error.ApiError{status_code: status, response: response}}
       ) do
    [
      status && "HTTP #{status}",
      error_code(response) && "code #{error_code(response)}",
      error_message(response)
    ]
    |> Enum.reject(&(&1 in [nil, ""]))
    |> Enum.join(": ")
    |> truncate(200)
  end

  defp api_error_summary({:error, reason}), do: reason |> inspect() |> truncate(200)
  defp api_error_summary(other), do: other |> inspect() |> truncate(200)

  defp error_code(%{code: code}), do: code
  defp error_code(%{"code" => code}), do: code
  defp error_code(_response), do: nil

  defp error_message(%{message: message}) when is_binary(message), do: message
  defp error_message(%{"message" => message}) when is_binary(message), do: message
  defp error_message(_response), do: nil

  defp truncate(value, max_length) when byte_size(value) > max_length do
    String.slice(value, 0, max_length) <> "…"
  end

  defp truncate(value, _max_length), do: value

  defp decode_search_results(body) do
    case Jason.decode(body) do
      {:ok, members} when is_list(members) ->
        {:ok, Enum.map(members, &normalize_member/1)}

      {:ok, other} ->
        {:error, {:unexpected_response, other}}

      {:error, reason} ->
        {:error, {:invalid_json, reason}}
    end
  end

  defp normalize_member(raw) when is_map(raw) do
    user = Map.get(raw, "user") || Map.get(raw, :user) || %{}

    %{
      user_id: parse_id(Map.get(user, "id") || Map.get(user, :id)),
      username: Map.get(user, "username") || Map.get(user, :username),
      global_name: Map.get(user, "global_name") || Map.get(user, :global_name),
      nick: Map.get(raw, "nick") || Map.get(raw, :nick),
      discriminator: Map.get(user, "discriminator") || Map.get(user, :discriminator),
      roles:
        raw
        |> Map.get("roles", Map.get(raw, :roles, []))
        |> Ids.parse_list()
    }
  end

  defp parse_id(id) do
    case Ids.parse(id) do
      {:ok, integer} -> integer
      :error -> nil
    end
  end
end
