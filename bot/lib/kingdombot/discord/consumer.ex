defmodule Kingdombot.Discord.Consumer do
  @moduledoc """
  Nostrum gateway event consumer.

  Registers global slash commands on READY (clearing legacy guild-scoped copies
  so user-installable commands work across servers and DMs), handles gateway
  interactions as a fallback when Discord is not yet configured to deliver
  interactions to the HTTP endpoint, sends automatic message replies, and
  enforces sticky roles on member updates and joins.
  """

  use Nostrum.Consumer

  require Logger

  alias Kingdombot.Discord.AutoResponder
  alias Kingdombot.Discord.Commands
  alias Kingdombot.Discord.Interactions
  alias Kingdombot.Discord.Presence
  alias Kingdombot.Discord.RoleEnforcer
  alias Kingdombot.Discord.RoleKeeper
  alias Kingdombot.Status

  @impl GenServer
  def init([]) do
    Nostrum.ConsumerGroup.join(self())

    # If the gateway became ready before this consumer joined the consumer
    # group, the READY event was missed. Catch up using Nostrum's cached bot
    # user so guild commands still get registered. Registration makes
    # blocking Discord REST calls, so it runs in a task: a slow Discord API
    # at boot must not delay the consumer (or the HTTP server that starts
    # after it) and a failed registration is retried by the next READY.
    case Nostrum.Cache.Me.get() do
      nil ->
        :ok

      user ->
        Status.set_discord_ready(%{username: user.username, guilds: 0})
        Presence.set_default()

        Task.start(fn ->
          register_commands()
          reconcile_sticky_roles()
        end)
    end

    {:ok, nil}
  end

  @impl Nostrum.Consumer
  def handle_event(event) do
    Kingdombot.Sentry.clear_context()

    Kingdombot.Sentry.count("discord.gateway.events", %{event: gateway_event_name(event)})

    result = do_handle_event(event)
    Kingdombot.Sentry.clear_context()
    result
  end

  defp do_handle_event({:READY, ready, _ws_state}) do
    Kingdombot.Sentry.span(
      "discord.gateway.ready",
      %{"discord.guild_count" => length(ready.guilds)},
      fn ->
        Logger.info(
          "Discord gateway ready as #{ready.user.username} (#{length(ready.guilds)} guild(s))"
        )

        Status.set_discord_ready(%{
          username: ready.user.username,
          guilds: length(ready.guilds)
        })

        Presence.set_default()
        register_commands()
        reconcile_sticky_roles()
        :ok
      end
    )
  end

  defp do_handle_event({:RESUMED, _payload, _ws_state}) do
    Presence.set_default()
  end

  defp do_handle_event({:INTERACTION_CREATE, interaction, _ws_state}) do
    response = Interactions.handle(interaction)

    case observed_gateway_call("create_interaction_response", %{}, fn ->
           Nostrum.Api.Interaction.create_response(interaction, response)
         end) do
      {:ok} ->
        :ok

      {:ok, _body} ->
        :ok

      error ->
        Logger.error("Failed to respond to interaction: #{inspect(error)}")
    end
  end

  defp do_handle_event({:MESSAGE_CREATE, message, _ws_state}) do
    case AutoResponder.handle_message(message) do
      {:reply, channel_id, content} ->
        case observed_gateway_call("message_create", %{"discord.channel_id" => channel_id}, fn ->
               Nostrum.Api.Message.create(channel_id, content)
             end) do
          {:ok, _message} ->
            Kingdombot.Sentry.count("discord.auto_responses", %{outcome: "sent"})
            :ok

          error ->
            Kingdombot.Sentry.count("discord.auto_responses", %{outcome: "failed"})

            Logger.error(
              "Failed to send auto-response in channel #{channel_id}: #{inspect(error)}"
            )
        end

      :ignore ->
        :ok
    end
  end

  defp do_handle_event(
         {:GUILD_MEMBER_UPDATE, {guild_id, _old_member, %{user_id: user_id, roles: roles}},
          _ws_state}
       )
       when is_integer(user_id) and is_list(roles) do
    RoleEnforcer.enforce_member(guild_id, user_id, roles)
  end

  defp do_handle_event(
         {:GUILD_MEMBER_ADD, {guild_id, %{user_id: user_id, roles: roles}}, _ws_state}
       )
       when is_integer(user_id) and is_list(roles) do
    RoleEnforcer.enforce_member(guild_id, user_id, roles)
  end

  defp do_handle_event({:GUILD_ROLE_DELETE, {guild_id, %{id: role_id}}, _ws_state})
       when is_integer(role_id) do
    handle_role_deleted(guild_id, role_id)
  end

  defp do_handle_event({:GUILD_ROLE_DELETE, {guild_id, role_id}, _ws_state})
       when is_integer(role_id) do
    handle_role_deleted(guild_id, role_id)
  end

  defp do_handle_event(_event), do: :ok

  defp handle_role_deleted(guild_id, role_id) do
    Kingdombot.Sentry.add_breadcrumb(
      "discord.role_keeper",
      "Removed sticky assignments for deleted role",
      %{guild_id: guild_id, role_id: role_id}
    )

    RoleKeeper.remove_role(guild_id, role_id)
  end

  defp observed_gateway_call(operation, attributes, fun) when is_function(fun, 0) do
    span_attributes =
      attributes
      |> Map.new(fn {key, value} -> {to_string(key), value} end)
      |> Map.put("discord.api.operation", operation)

    Kingdombot.Sentry.add_breadcrumb(
      "discord.api",
      "Discord gateway API: #{operation}",
      %{operation: operation}
    )

    result =
      Kingdombot.Sentry.span("discord.api.#{operation}", span_attributes, fn ->
        result = fun.()
        outcome = gateway_call_outcome(result)
        OpenTelemetry.Tracer.set_attribute("discord.api.outcome", outcome)

        if outcome != "success" do
          OpenTelemetry.Tracer.set_status(OpenTelemetry.status(:error, inspect(result)))
        end

        result
      end)

    Kingdombot.Sentry.count("discord.api.calls", %{
      operation: operation,
      outcome: gateway_call_outcome(result)
    })

    result
  end

  defp gateway_call_outcome(:ok), do: "success"
  defp gateway_call_outcome({:ok}), do: "success"
  defp gateway_call_outcome({:ok, _value}), do: "success"
  defp gateway_call_outcome({:error, _reason}), do: "error"
  defp gateway_call_outcome(_other), do: "unexpected"

  defp gateway_event_name({name, _payload, _ws_state}) when is_atom(name) do
    name |> Atom.to_string() |> String.downcase()
  end

  defp gateway_event_name(_event), do: "unknown"

  defp reconcile_sticky_roles do
    with {:ok, guild_id} <- configured_guild_id() do
      case Kingdombot.Sentry.start_task(fn ->
             RoleEnforcer.reconcile(guild_id)
           end) do
        {:ok, _pid} ->
          :ok

        {:error, reason} ->
          Logger.warning("Could not start sticky role reconciliation: #{inspect(reason)}")
      end
    end

    :ok
  end

  defp register_commands do
    if register_global_commands() do
      clear_guild_commands()
    end
  end

  defp configured_guild_id do
    case Application.get_env(:kingdombot, :discord_guild_id) do
      guild_id when is_binary(guild_id) and guild_id != "" ->
        case Integer.parse(guild_id) do
          {id, ""} ->
            {:ok, id}

          _ ->
            Logger.error(
              "DISCORD_GUILD_ID is not a valid guild ID; skipping command registration"
            )

            :error
        end

      _ ->
        :error
    end
  end

  defp register_global_commands do
    result =
      observed_gateway_call(
        "application_command_bulk_overwrite_global",
        %{},
        fn ->
          Nostrum.Api.ApplicationCommand.bulk_overwrite_global_commands(Commands.definitions())
        end
      )

    case result do
      {:ok, commands} ->
        Logger.info("Registered #{length(commands)} global slash command(s)")
        true

      error ->
        Logger.error("Failed to register global slash commands: #{inspect(error)}")
        false
    end
  end

  # User-installable commands must be global, so legacy guild-scoped copies are
  # removed once global registration succeeds (they would shadow/duplicate the
  # global commands in the configured guild).
  defp clear_guild_commands do
    case configured_guild_id() do
      {:ok, guild_id} ->
        result =
          observed_gateway_call(
            "application_command_bulk_overwrite",
            %{"discord.guild_id" => guild_id},
            fn ->
              Nostrum.Api.ApplicationCommand.bulk_overwrite_guild_commands(guild_id, [])
            end
          )

        case result do
          {:ok, commands} ->
            Logger.info(
              "Cleared #{length(commands)} legacy guild slash command(s) in guild #{guild_id}"
            )

          error ->
            Logger.error("Failed to clear legacy guild slash commands: #{inspect(error)}")
        end

      :error ->
        :ok
    end
  end
end
