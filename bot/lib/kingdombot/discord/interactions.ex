defmodule Kingdombot.Discord.Interactions do
  @moduledoc """
  Maps Discord interaction payloads to Discord interaction responses.

  Handles both JSON-decoded payloads from the HTTP interactions endpoint (string
  keys) and `Nostrum.Struct.Interaction` structs received over the gateway.
  """

  require Logger

  alias Kingdombot.Discord.{Commands, DiscordApi, RoleCommands}

  @music_commands ["track", "album", "artist"]

  @ping 1
  @application_command 2
  @message_component 3
  @modal_submit 5

  @pong 1
  @channel_message_with_source 4
  @deferred_channel_message_with_source 5
  @modal 9
  @ephemeral_flag 64

  @doc """
  Returns the interaction response map for a verified Discord interaction.
  """
  @spec handle(map() | struct(), keyword()) :: map()
  def handle(payload, opts \\ []) do
    source =
      Keyword.get(
        opts,
        :source,
        if(Keyword.get(opts, :defer_modal_submits, false), do: :http, else: :gateway)
      )

    opts = Keyword.put_new(opts, :source, source)
    context = Kingdombot.Sentry.set_interaction_context(payload, source: source)
    started_at = System.monotonic_time(:millisecond)

    result =
      Kingdombot.Sentry.span(
        "discord.interaction.handle",
        span_attributes(context),
        fn -> do_handle(payload, opts) end
      )

    record_outcome(context, result, started_at)
    result
  end

  defp do_handle(%{"type" => @ping}, _opts), do: %{type: @pong}

  defp do_handle(
         %{"type" => @application_command, "data" => %{"name" => name}} = interaction,
         opts
       ) do
    cond do
      name == "purge" and interaction_target(interaction) != :error ->
        defer_purge_command(interaction, opts)

        %{
          type: @deferred_channel_message_with_source,
          data: %{flags: @ephemeral_flag}
        }

      name in @music_commands and Keyword.get(opts, :defer_music_commands, false) and
          deferred_capable?(interaction) ->
        defer_music_command(name, interaction, opts)
        %{type: @deferred_channel_message_with_source}

      true ->
        command_response(name, interaction, opts)
    end
  end

  defp do_handle(%{"type" => @modal_submit} = interaction, opts) do
    if Keyword.get(opts, :defer_modal_submits, false) and deferred_capable?(interaction) do
      defer_modal_submit(interaction, opts)

      %{
        type: @deferred_channel_message_with_source,
        data: %{flags: @ephemeral_flag}
      }
    else
      modal_submit_response(RoleCommands.handle_modal_submit(interaction, opts))
    end
  end

  defp do_handle(%{"type" => @message_component}, _opts) do
    channel_message("This interaction is not implemented yet.", ephemeral: true)
  end

  defp do_handle(%{"type" => @application_command}, _opts) do
    channel_message("This command is not implemented yet.", ephemeral: true)
  end

  defp do_handle(%Nostrum.Struct.Interaction{type: @ping}, _opts), do: %{type: @pong}

  defp do_handle(
         %Nostrum.Struct.Interaction{type: @application_command, data: data} = interaction,
         opts
       ) do
    name = command_name(data)

    if name == "purge" and interaction_target(interaction) != :error do
      defer_purge_command(interaction, opts)

      %{
        type: @deferred_channel_message_with_source,
        data: %{flags: @ephemeral_flag}
      }
    else
      command_response(name, interaction, opts)
    end
  end

  defp do_handle(%Nostrum.Struct.Interaction{type: @message_component}, _opts) do
    channel_message("This interaction is not implemented yet.", ephemeral: true)
  end

  defp do_handle(%Nostrum.Struct.Interaction{type: @modal_submit} = interaction, opts) do
    # Role modals work over the gateway fallback too: handle them synchronously
    # and answer the interaction with the result.
    modal_submit_response(RoleCommands.handle_modal_submit(interaction, opts))
  end

  defp do_handle(%Nostrum.Struct.Interaction{}, _opts) do
    channel_message("Unsupported interaction.", ephemeral: true)
  end

  defp do_handle(_payload, _opts) do
    channel_message("Unsupported interaction.", ephemeral: true)
  end

  defp span_attributes(context) do
    %{
      "discord.source" => context.source,
      "discord.interaction_type" => context.interaction_type,
      "discord.command" => context.command,
      "discord.guild_id" => context.guild_id,
      "discord.channel_id" => context.channel_id
    }
  end

  defp record_outcome(context, result, started_at) do
    outcome = response_kind(result)
    duration_ms = System.monotonic_time(:millisecond) - started_at

    Logger.info("Discord interaction handled",
      discord_source: context.source,
      discord_interaction_type: context.interaction_type,
      discord_command: context.command,
      discord_guild_id: context.guild_id,
      discord_channel_id: context.channel_id,
      discord_user_id: context.user_id,
      discord_response_type: outcome
    )

    Kingdombot.Sentry.count(
      "discord.interactions",
      %{
        interaction_type: context.interaction_type,
        source: context.source,
        command: context.command,
        outcome: outcome
      }
    )

    Kingdombot.Sentry.distribution(
      "discord.interaction.duration",
      duration_ms,
      %{
        interaction_type: context.interaction_type,
        source: context.source,
        outcome: outcome
      },
      "millisecond"
    )
  end

  defp response_kind(%{type: @pong}), do: "pong"
  defp response_kind(%{type: @deferred_channel_message_with_source}), do: "deferred"
  defp response_kind(%{type: @modal}), do: "modal"

  defp response_kind(%{type: @channel_message_with_source, data: %{flags: @ephemeral_flag}}),
    do: "ephemeral"

  defp response_kind(%{type: @channel_message_with_source, data: %{embeds: [_ | _]}}),
    do: "embed"

  defp response_kind(%{type: @channel_message_with_source}), do: "message"
  defp response_kind(_result), do: "unknown"

  defp command_name(%{name: name}) when is_binary(name), do: name
  defp command_name(_data), do: nil

  defp command_response(name, interaction, opts) do
    case Commands.handle(name, interaction, opts) do
      {:message, content} -> channel_message(content)
      {:ephemeral, content} -> channel_message(content, ephemeral: true)
      {:embed, embed} -> channel_message(nil, embeds: [embed])
      {:modal, data} -> %{type: @modal, data: data}
      :unknown -> channel_message("Unknown command.", ephemeral: true)
    end
  end

  defp modal_submit_response({:ephemeral, content}) do
    channel_message(content, ephemeral: true)
  end

  defp modal_submit_response({:message, content}) do
    channel_message(content)
  end

  defp defer_music_command(name, interaction, opts) do
    application_id = interaction["application_id"]
    token = interaction["token"]
    edit_response = Keyword.get(opts, :edit_response, &DiscordApi.edit_interaction_response/3)

    delete_response =
      Keyword.get(opts, :delete_response, &DiscordApi.delete_interaction_response/2)

    create_followup =
      Keyword.get(opts, :create_followup, &DiscordApi.create_interaction_followup/3)

    start_task = Keyword.get(opts, :start_task, &Task.start/1)
    source = Keyword.get(opts, :source, :http)
    otel_ctx = OpenTelemetry.Ctx.get_current()
    context = Kingdombot.Sentry.interaction_context(interaction, source: source)

    start_task.(fn ->
      if otel_ctx not in [nil, :undefined] do
        OpenTelemetry.Ctx.attach(otel_ctx)
      end

      Kingdombot.Sentry.apply_context(context)

      span_attrs = %{
        "discord.source" => context.source,
        "discord.command" => name,
        "discord.guild_id" => context.guild_id,
        "discord.user_id" => context.user_id
      }

      {kind, payload, outcome} =
        try do
          result =
            Kingdombot.Sentry.span("discord.music_command.background", span_attrs, fn ->
              Commands.handle(name, interaction, opts)
            end)

          {kind, payload} = command_result_payload(result)
          {kind, payload, "success"}
        rescue
          exception ->
            Logger.warning(
              "Music command failed: #{Exception.message(exception)}",
              discord_operation: "music_command",
              discord_command: name,
              discord_guild_id: context.guild_id,
              discord_user_id: context.user_id
            )

            Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)

            {:ephemeral,
             %{
               content: "`[error]` Something went wrong. Try again in a moment.",
               flags: @ephemeral_flag
             }, "error"}
        end

      Kingdombot.Sentry.count("discord.music_command.background", %{
        command: name,
        outcome: outcome
      })

      deliver_deferred_message(
        kind,
        payload,
        %{application_id: application_id, token: token, name: name, context: context},
        %{
          edit_response: edit_response,
          delete_response: delete_response,
          create_followup: create_followup
        }
      )
    end)

    :ok
  end

  defp command_result_payload({:embed, embed}), do: {:public, %{embeds: [embed]}}
  defp command_result_payload({:message, content}), do: {:public, %{content: content}}

  defp command_result_payload({:ephemeral, content}),
    do: {:ephemeral, %{content: content, flags: @ephemeral_flag}}

  defp command_result_payload(_other),
    do:
      {:ephemeral,
       %{content: "`[error]` Something went wrong. Try again.", flags: @ephemeral_flag}}

  defp deliver_deferred_message(kind, payload, target, callbacks) do
    result =
      try do
        if kind == :ephemeral do
          # Ephemerality is fixed at the initial ACK. The music commands ACK
          # publicly so a successful share is visible, so an error replaces
          # that deferral with an ephemeral follow-up.
          _ = callbacks.delete_response.(target.application_id, target.token)
          callbacks.create_followup.(target.application_id, target.token, payload)
        else
          callbacks.edit_response.(target.application_id, target.token, payload)
        end
      rescue
        exception ->
          Logger.error(
            "Deferred music command delivery raised: #{Exception.message(exception)}",
            discord_operation: "music_command",
            discord_command: target.name,
            discord_guild_id: target.context.guild_id,
            discord_user_id: target.context.user_id
          )

          Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)
          {:error, exception}
      end

    case result do
      :ok ->
        :ok

      {:ok, _value} ->
        :ok

      {:error, reason} ->
        Logger.error(
          "Failed to deliver deferred music command response: #{inspect(reason)}",
          discord_operation: "music_command",
          discord_command: target.name,
          discord_guild_id: target.context.guild_id,
          discord_user_id: target.context.user_id
        )

        :ok

      other ->
        Logger.error(
          "Unexpected deferred music command delivery result: #{inspect(other)}",
          discord_operation: "music_command",
          discord_command: target.name
        )

        :ok
    end
  end

  defp deferred_capable?(%{"application_id" => application_id, "token" => token})
       when is_binary(application_id) and application_id != "" and is_binary(token) and
              token != "" do
    true
  end

  defp deferred_capable?(_interaction), do: false

  defp defer_purge_command(interaction, opts) do
    {:ok, application_id, token} = interaction_target(interaction)
    edit_response = Keyword.get(opts, :edit_response, &DiscordApi.edit_interaction_response/3)
    start_task = Keyword.get(opts, :start_task, &Task.start/1)
    source = Keyword.get(opts, :source, :http)
    otel_ctx = OpenTelemetry.Ctx.get_current()
    context = Kingdombot.Sentry.interaction_context(interaction, source: source)

    start_task.(fn ->
      if otel_ctx not in [nil, :undefined] do
        OpenTelemetry.Ctx.attach(otel_ctx)
      end

      Kingdombot.Sentry.apply_context(context)

      span_attrs = %{
        "discord.source" => context.source,
        "discord.command" => "purge",
        "discord.guild_id" => context.guild_id,
        "discord.channel_id" => context.channel_id,
        "discord.user_id" => context.user_id
      }

      {content, outcome} =
        try do
          result =
            Kingdombot.Sentry.span("discord.purge_command.background", span_attrs, fn ->
              Commands.handle("purge", interaction, opts)
            end)

          {content, outcome} = purge_result_payload(result)
          {content, outcome}
        rescue
          exception ->
            Logger.warning(
              "Purge command failed: #{Exception.message(exception)}",
              discord_operation: "purge",
              discord_command: "purge",
              discord_guild_id: context.guild_id,
              discord_user_id: context.user_id
            )

            Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)

            {"`[purge]` Something went wrong. Try again in a moment.", "error"}
        end

      Kingdombot.Sentry.count("discord.purge_command.background", %{outcome: outcome})

      try do
        edit_result =
          Kingdombot.Sentry.span(
            "discord.purge_command.edit_response",
            Map.put(span_attrs, "discord.outcome", outcome),
            fn -> edit_response.(application_id, token, content) end
          )

        case edit_result do
          :ok ->
            :ok

          {:ok, _response} ->
            :ok

          {:error, reason} ->
            Logger.error("Failed to edit purge interaction response: #{inspect(reason)}")

          other ->
            Logger.error("Unexpected purge response edit result: #{inspect(other)}")
        end
      rescue
        exception ->
          Logger.error(
            "Deferred purge edit raised: #{Exception.message(exception)}",
            discord_operation: "purge",
            discord_command: "purge",
            discord_guild_id: context.guild_id,
            discord_user_id: context.user_id
          )

          Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)
      end
    end)

    :ok
  end

  defp purge_result_payload({:ephemeral, content}) when is_binary(content),
    do: {content, "success"}

  defp purge_result_payload({:message, content}) when is_binary(content),
    do: {content, "success"}

  defp purge_result_payload(_other),
    do: {"`[purge]` Something went wrong. Try again.", "success"}

  defp interaction_target(%{"application_id" => application_id, "token" => token})
       when (is_binary(application_id) or is_integer(application_id)) and is_binary(token) and
              token != "" do
    {:ok, application_id, token}
  end

  defp interaction_target(%Nostrum.Struct.Interaction{
         application_id: application_id,
         token: token
       })
       when not is_nil(application_id) and is_binary(token) and token != "" do
    {:ok, application_id, token}
  end

  defp interaction_target(_interaction), do: :error

  defp defer_modal_submit(interaction, opts) do
    application_id = interaction["application_id"]
    token = interaction["token"]
    edit_response = Keyword.get(opts, :edit_response, &DiscordApi.edit_interaction_response/3)
    start_task = Keyword.get(opts, :start_task, &Task.start/1)
    source = Keyword.get(opts, :source, :http)
    otel_ctx = OpenTelemetry.Ctx.get_current()
    context = Kingdombot.Sentry.interaction_context(interaction, source: source)

    start_task.(fn ->
      if otel_ctx not in [nil, :undefined] do
        OpenTelemetry.Ctx.attach(otel_ctx)
      end

      Kingdombot.Sentry.apply_context(context)

      span_attrs = %{
        "discord.source" => context.source,
        "discord.command" => context.command,
        "discord.guild_id" => context.guild_id,
        "discord.user_id" => context.user_id
      }

      {_kind, content, outcome} =
        try do
          {kind, response_content} =
            Kingdombot.Sentry.span("discord.modal_submit.background", span_attrs, fn ->
              RoleCommands.handle_modal_submit(interaction, opts)
            end)

          {kind, response_content, "success"}
        rescue
          exception ->
            Logger.warning(
              "Modal submit failed: #{Exception.message(exception)}",
              discord_operation: "modal_submit",
              discord_guild_id: context.guild_id,
              discord_user_id: context.user_id
            )

            Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)

            {:ephemeral, "Something went wrong while updating the role. Please try again.",
             "error"}
        end

      Kingdombot.Sentry.count("discord.modal_submit.background", %{
        command: context.command,
        outcome: outcome
      })

      try do
        edit_result =
          Kingdombot.Sentry.span(
            "discord.modal_submit.edit_response",
            Map.put(span_attrs, "discord.outcome", outcome),
            fn ->
              result = edit_response.(application_id, token, content)
              edit_outcome = edit_response_outcome(result)

              OpenTelemetry.Tracer.set_attribute("discord.outcome", edit_outcome)

              if edit_outcome == "error" do
                OpenTelemetry.Tracer.set_status(OpenTelemetry.status(:error, inspect(result)))
              end

              result
            end
          )

        edit_outcome = edit_response_outcome(edit_result)

        Kingdombot.Sentry.count("discord.modal_submit.edit_response", %{
          command: context.command,
          outcome: edit_outcome
        })

        case edit_result do
          :ok ->
            :ok

          {:ok, _response} ->
            :ok

          {:error, reason} ->
            Logger.error("Failed to edit deferred interaction response: #{inspect(reason)}")

          other ->
            Logger.error("Unexpected response editing interaction: #{inspect(other)}")
        end
      rescue
        # A raised edit (Nostrum crash, bad payload) would otherwise kill the
        # deferred task and leave the user on "thinking" forever.
        exception ->
          Logger.error(
            "Deferred modal edit raised: #{Exception.message(exception)}",
            discord_operation: "modal_submit",
            discord_guild_id: context.guild_id,
            discord_user_id: context.user_id
          )

          Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)
      end
    end)

    :ok
  end

  defp edit_response_outcome(:ok), do: "success"
  defp edit_response_outcome({:ok, _response}), do: "success"
  defp edit_response_outcome(_result), do: "error"

  defp channel_message(content, opts \\ []) do
    data =
      case content do
        value when is_binary(value) and value != "" -> %{content: value}
        _other -> %{}
      end

    data =
      case Keyword.get(opts, :embeds) do
        embeds when is_list(embeds) and embeds != [] -> Map.put(data, :embeds, embeds)
        _other -> data
      end

    data =
      if Keyword.get(opts, :ephemeral, false) do
        Map.put(data, :flags, @ephemeral_flag)
      else
        data
      end

    %{type: @channel_message_with_source, data: data}
  end
end
