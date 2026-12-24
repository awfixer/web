defmodule Kingdombot.Discord.Consumer do
  @moduledoc """
  Nostrum gateway event consumer.

  Registers global slash commands on READY (clearing legacy guild-scoped copies
  so user-installable commands work across servers and DMs), handles gateway
  interactions as a fallback when Discord is not yet configured to deliver
  interactions to the HTTP endpoint, sends automatic message replies, and
  enforces sticky roles on member updates and joins.
  """

  # Nostrum's `use Nostrum.Consumer` injects these GenServer callbacks plus a
  # `handle_event(_) -> :noop` fallback whose catch-all Elixir 1.20 flags as
  # redundant next to every override (fixed on nostrum master, unreleased at
  # 0.10.4). Defining the callbacks directly keeps the same lifecycle without
  # the dead clause. (Nostrum's injected spec also carried `max_restarts: 0`,
  # but that is a supervisor-level option — inert in a child spec and rejected
  # by `Supervisor.child_spec/2` when passed through `use` — so it is dropped.)
  use GenServer, restart: :permanent, shutdown: 500

  @behaviour Nostrum.Consumer

  require Logger

  alias Kingdombot.Discord.AutoModeration
  alias Kingdombot.Discord.AutoResponder
  alias Kingdombot.Discord.Commands
  alias Kingdombot.Discord.Interactions
  alias Kingdombot.Discord.Presence
  alias Kingdombot.Discord.Quarantine
  alias Kingdombot.Discord.RoleEnforcer
  alias Kingdombot.Discord.RoleKeeper
  alias Kingdombot.Discord.SpamTrap
  alias Kingdombot.Discord.VerifyChannel
  alias Kingdombot.Discord.Verification
  alias Kingdombot.Status

  def start_link(opts) do
    GenServer.start_link(__MODULE__, [], opts)
  end

  @impl GenServer
  def init([]) do
    Nostrum.ConsumerGroup.join(self())
    schedule_verification_sweep()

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
          reconcile_quarantines()
          reconcile_verification()
          SpamTrap.ensure_notice(bot_user_id: user.id)
          VerifyChannel.ensure_embed(bot_user_id: user.id)
        end)
    end

    {:ok, nil}
  end

  # Nostrum's gateway dispatcher (injected by the old `use` macro): each
  # event runs in its own task so one failing handler cannot crash the
  # consumer or block the shard session.
  @impl GenServer
  def handle_info({:event, event}, state) do
    {:ok, _pid} =
      Task.start(fn ->
        try do
          handle_event(event)
        rescue
          e ->
            Logger.error("Error in event handler: #{Exception.format(:error, e, __STACKTRACE__)}")
        end
      end)

    {:noreply, state}
  end

  def handle_info(:verification_sweep, state) do
    {:ok, _pid} =
      Task.start(fn ->
        try do
          Verification.sweep()
        rescue
          e ->
            Logger.error(
              "Error in verification sweep: #{Exception.format(:error, e, __STACKTRACE__)}"
            )
        end
      end)

    schedule_verification_sweep()
    {:noreply, state}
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
        reconcile_quarantines()
        reconcile_verification()
        SpamTrap.ensure_notice(bot_user_id: ready.user.id)
        VerifyChannel.ensure_embed(bot_user_id: ready.user.id)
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
    if SpamTrap.trap_channel?(message.channel_id) do
      handle_spam_trap_message(message)
    else
      handle_auto_response(message)
    end
  end

  defp do_handle_event(
         {:GUILD_MEMBER_UPDATE, {guild_id, _old_member, %{user_id: user_id, roles: roles}},
          _ws_state}
       )
       when is_integer(user_id) and is_list(roles) do
    Quarantine.enforce_member(guild_id, user_id, roles)
    RoleEnforcer.enforce_member(guild_id, user_id, roles)
    Verification.handle_member_update(guild_id, user_id, roles)
  end

  defp do_handle_event(
         {:GUILD_MEMBER_ADD, {guild_id, %{user_id: user_id, roles: roles}}, _ws_state}
       )
       when is_integer(user_id) and is_list(roles) do
    Quarantine.enforce_member(guild_id, user_id, roles)
    RoleEnforcer.enforce_member(guild_id, user_id, roles)
    Verification.handle_member_add(guild_id, user_id, roles)
  end

  defp do_handle_event({:CHANNEL_CREATE, %{guild_id: guild_id, id: channel_id}, _ws_state})
       when is_integer(guild_id) and is_integer(channel_id) do
    Quarantine.lock_channel(guild_id, channel_id)
  end

  defp do_handle_event({:AUTO_MODERATION_ACTION_EXECUTION, execution, _ws_state}) do
    AutoModeration.handle_action_execution(execution)
  end

  defp do_handle_event({:AUTO_MODERATION_RULE_EXECUTION, execution, _ws_state}) do
    AutoModeration.handle_action_execution(execution)
  end

  defp do_handle_event({:AUTO_MODERATION_RULE_CREATE, rule, _ws_state}) do
    AutoModeration.handle_rule_event(:created, rule)
  end

  defp do_handle_event({:AUTO_MODERATION_RULE_UPDATE, rule, _ws_state}) do
    AutoModeration.handle_rule_event(:updated, rule)
  end

  defp do_handle_event({:AUTO_MODERATION_RULE_DELETE, rule, _ws_state}) do
    AutoModeration.handle_rule_event(:deleted, rule)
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

  defp handle_spam_trap_message(message) do
    case SpamTrap.handle_message(message) do
      {:banned, _user_id} -> :ok
      {:error, _reason} -> :ok
      :ignore -> :ok
    end
  end

  defp handle_auto_response(message) do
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
      # Sentry.start_task/1 returns {:ok, pid()} (Task.start's result); the
      # fire-and-forget result is discarded on purpose — a failed
      # reconciliation is retried by the next gateway READY or member event.
      _ =
        Kingdombot.Sentry.start_task(fn ->
          RoleEnforcer.reconcile(guild_id)
        end)
    end

    :ok
  end

  defp reconcile_quarantines do
    with {:ok, guild_id} <- configured_guild_id() do
      _ =
        Kingdombot.Sentry.start_task(fn ->
          Quarantine.reconcile(guild_id)
        end)
    end

    :ok
  end

  defp reconcile_verification do
    with {:ok, guild_id} <- configured_guild_id() do
      _ =
        Kingdombot.Sentry.start_task(fn ->
          Verification.backfill(guild_id)
        end)
    end

    :ok
  end

  defp schedule_verification_sweep do
    Process.send_after(self(), :verification_sweep, 60_000)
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
