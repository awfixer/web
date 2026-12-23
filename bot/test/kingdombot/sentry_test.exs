defmodule Kingdombot.SentryTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog
  import Sentry.Test.Assertions

  require Logger

  alias Kingdombot.Discord.Interactions
  alias Nostrum.Struct.Interaction
  alias Nostrum.Struct.User

  setup do
    on_exit(fn -> Kingdombot.Sentry.clear_context() end)
    :ok
  end

  describe "scrubbing" do
    test "before_send redacts sensitive keys recursively across event fields" do
      event = %Sentry.Event{
        event_id: "event-id",
        timestamp: "2026-01-01T00:00:00Z",
        extra: %{
          token: "secret-token",
          nested: %{"api_key" => "secret-key", "safe" => "kept"},
          list: [%{"password" => "hunter2"}]
        },
        tags: %{"discord.command" => "ping", "authorization" => "Bearer secret"},
        contexts: %{
          discord: %{guild_id: "100", interaction_token: "secret"}
        },
        user: %{id: "42", username: "alice"},
        request: %Sentry.Interfaces.Request{headers: %{"x-signature-ed25519" => "sig"}},
        breadcrumbs: [
          %Sentry.Interfaces.Breadcrumb{
            category: "discord.api",
            data: %{"role_id" => "5", "cookie" => "session"}
          }
        ]
      }

      scrubbed = Kingdombot.Sentry.before_send(event)

      assert scrubbed.extra.token == "[Filtered]"
      assert scrubbed.extra.nested["api_key"] == "[Filtered]"
      assert scrubbed.extra.nested["safe"] == "kept"
      assert hd(scrubbed.extra.list)["password"] == "[Filtered]"
      assert scrubbed.tags["authorization"] == "[Filtered]"
      assert scrubbed.tags["discord.command"] == "ping"
      assert scrubbed.contexts.discord.guild_id == "100"
      assert scrubbed.contexts.discord.interaction_token == "[Filtered]"
      assert scrubbed.user == %{id: "42", username: "alice"}
      assert scrubbed.request.headers["x-signature-ed25519"] == "[Filtered]"
      assert hd(scrubbed.breadcrumbs).data["cookie"] == "[Filtered]"
      assert hd(scrubbed.breadcrumbs).data["role_id"] == "5"
    end

    test "before_send attaches the active OpenTelemetry trace context" do
      event = %Sentry.Event{
        event_id: "event-id",
        timestamp: "2026-01-01T00:00:00Z",
        contexts: %{}
      }

      parent = self()

      assert :ok =
               Kingdombot.Sentry.span("test.trace", %{}, fn ->
                 span_ctx = OpenTelemetry.Tracer.current_span_ctx()
                 send(parent, {:online_contexts, Kingdombot.Sentry.before_send(event).contexts})
                 _ = span_ctx
                 :ok
               end)

      assert_received {:online_contexts, contexts}
      assert contexts.trace.trace_id != "00000000000000000000000000000000"
    end
  end

  describe "interaction context" do
    test "extracts HTTP interaction ids, command, and user without content" do
      payload = %{
        "type" => 2,
        "id" => "555",
        "guild_id" => "100",
        "channel_id" => "200",
        "data" => %{"name" => "ping", "options" => [%{"value" => "secret"}]},
        "member" => %{"user" => %{"id" => "42", "username" => "alice"}}
      }

      context = Kingdombot.Sentry.interaction_context(payload, source: :http)

      assert context.source == "http"
      assert context.interaction_type == "application_command"
      assert context.command == "ping"
      assert context.user_id == "42"
      assert context.username == "alice"
      assert context.guild_id == "100"
      assert context.channel_id == "200"
      assert context.interaction_id == "555"

      assert context.tags == %{
               "discord.source" => "http",
               "discord.interaction_type" => "application_command",
               "discord.command" => "ping",
               "discord.guild_id" => "100",
               "discord.channel_id" => "200"
             }

      assert context.user == %{id: "42", username: "alice"}

      assert context.logger_metadata == %{
               discord_source: "http",
               discord_interaction_type: "application_command",
               discord_command: "ping",
               discord_guild_id: "100",
               discord_channel_id: "200",
               discord_user_id: "42",
               interaction_id: "555"
             }

      refute inspect(context) =~ "secret"
    end

    test "extracts modal submissions and Nostrum gateway structs" do
      modal = %{
        "type" => 5,
        "data" => %{"custom_id" => "manage_role_modal"},
        "member" => %{"user" => %{"id" => "42"}}
      }

      modal_context = Kingdombot.Sentry.interaction_context(modal, source: :http)
      assert modal_context.interaction_type == "modal_submit"
      assert modal_context.command == "manage_role_modal"
      assert modal_context.user_id == "42"

      gateway = %Interaction{
        id: 777,
        type: 2,
        guild_id: 100,
        channel_id: 200,
        data: %Nostrum.Struct.ApplicationCommandInteractionData{name: "status"},
        user: %User{id: 42, username: "alice"}
      }

      gateway_context = Kingdombot.Sentry.interaction_context(gateway)
      assert gateway_context.source == "gateway"
      assert gateway_context.interaction_type == "application_command"
      assert gateway_context.command == "status"
      assert gateway_context.user_id == "42"
      assert gateway_context.username == "alice"
      assert gateway_context.guild_id == "100"
      assert gateway_context.channel_id == "200"
      assert gateway_context.interaction_id == "777"
    end

    test "handles unsupported payloads safely" do
      context = Kingdombot.Sentry.interaction_context("not a map")
      assert context.interaction_type == "unknown"
      assert context.command == nil
      assert context.user_id == nil
    end
  end

  describe "reporting integration" do
    setup do
      Sentry.Test.setup_sentry(dedup_events: false)
    end

    test "captures exceptions with interaction user, tags, and extra context" do
      payload = %{
        "type" => 2,
        "guild_id" => "100",
        "channel_id" => "200",
        "data" => %{"name" => "status"},
        "member" => %{"user" => %{"id" => "42", "username" => "alice"}}
      }

      Kingdombot.Sentry.set_interaction_context(payload, source: :http)

      try do
        raise "interaction exploded"
      rescue
        exception ->
          Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)
      end

      event =
        assert_sentry_report(:event,
          user: %{id: "42", username: "alice"},
          tags: %{
            "discord.source" => "http",
            "discord.command" => "status",
            "discord.interaction_type" => "application_command",
            "discord.guild_id" => "100"
          }
        )

      assert event.original_exception == %RuntimeError{message: "interaction exploded"}
      assert event.extra.discord.command == "status"
      assert event.extra.discord.guild_id == "100"
    end

    test "handles interactions with logs and metrics" do
      previous_level = Logger.level()
      Logger.configure(level: :info)
      on_exit(fn -> Logger.configure(level: previous_level) end)

      Kingdombot.Telemetry.Exporter.configure(
        [
          endpoint: "https://example.invalid",
          token: "test-token",
          environment: "test",
          release: "kingdombot@test",
          service_name: "kingdombot"
        ],
        sender: fn _signal, _payload, _config -> :ok end,
        flush_interval: 3_600_000
      )

      on_exit(fn -> Kingdombot.Telemetry.Exporter.configure([]) end)

      payload = %{
        "type" => 2,
        "guild_id" => "100",
        "channel_id" => "200",
        "data" => %{"name" => "ping"},
        "member" => %{"user" => %{"id" => "42", "username" => "alice"}}
      }

      log =
        capture_log(fn ->
          assert %{type: 4, data: %{content: "`[pong]` online."}} =
                   Interactions.handle(payload, source: :http)
        end)

      assert log =~ "Discord interaction handled"

      snapshot = Kingdombot.Telemetry.Exporter.snapshot()

      counter =
        Enum.find(snapshot.metrics, fn series ->
          series.name == "discord.interactions"
        end)

      assert counter.kind == :count
      assert counter.attributes["outcome"] == "message"
      assert counter.attributes["interaction_type"] == "application_command"
      assert counter.attributes["source"] == "http"
      assert counter.attributes["command"] == "ping"

      assert Enum.any?(snapshot.metrics, fn series ->
               series.name == "discord.interaction.duration" and
                 series.kind == :distribution
             end)
    end

    test "records an OpenTelemetry span and links captured errors to its trace" do
      parent = self()

      assert :ok =
               Kingdombot.Sentry.span(
                 "test.operation",
                 %{"test.attribute" => "yes"},
                 fn ->
                   span_ctx = OpenTelemetry.Tracer.current_span_ctx()
                   assert OpenTelemetry.Span.is_valid(span_ctx)

                   send(
                     parent,
                     {:span_ids, OpenTelemetry.Span.hex_trace_id(span_ctx),
                      OpenTelemetry.Span.hex_span_id(span_ctx)}
                   )

                   try do
                     raise "span failure"
                   rescue
                     exception ->
                       Sentry.capture_exception(exception, stacktrace: __STACKTRACE__)
                   end

                   :ok
                 end
               )

      assert_receive {:span_ids, trace_id, span_id}

      event =
        assert_sentry_report(:event,
          original_exception: %RuntimeError{message: "span failure"}
        )

      assert event.contexts.trace.trace_id == trace_id
      assert event.contexts.trace.span_id == span_id
    end

    test "propagates context into deferred modal tasks and captures failures" do
      Kingdombot.TestDiscordApi.reset()

      Kingdombot.TestDiscordApi.configure(
        create_role: fn _guild_id, _options, _reason -> raise "Discord unreachable" end
      )

      # The effective owner id the owner gate checks against (config or the
      # dev default).
      owner_id = Kingdombot.Discord.Owner.owner_id()
      parent = self()

      payload = %{
        "type" => 5,
        "id" => "999",
        "guild_id" => "100",
        "channel_id" => "200",
        "application_id" => "111",
        "token" => "interaction-token",
        "data" => %{
          "custom_id" => "create_role_modal",
          "components" => [
            %{
              "type" => 18,
              "component" => %{
                "type" => 4,
                "custom_id" => "role_name",
                "value" => "Knight"
              }
            },
            %{
              "type" => 18,
              "component" => %{
                "type" => 4,
                "custom_id" => "role_color",
                "value" => "blue"
              }
            }
          ]
        },
        "member" => %{
          "user" => %{"id" => to_string(owner_id), "username" => "owner"}
        }
      }

      assert %{type: 5, data: %{flags: 64}} =
               Interactions.handle(payload,
                 defer_modal_submits: true,
                 source: :http,
                 api: Kingdombot.TestDiscordApi,
                 start_task: fn fun -> fun.() end,
                 edit_response: fn application_id, token, content ->
                   send(parent, {:edited, application_id, token, content})
                   :ok
                 end
               )

      assert_receive {:edited, "111", "interaction-token", content}
      assert content =~ "Something went wrong while updating the role"

      event =
        assert_sentry_report(:event,
          user: %{id: to_string(owner_id), username: "owner"},
          tags: %{
            "discord.source" => "http",
            "discord.command" => "create_role_modal",
            "discord.interaction_type" => "modal_submit"
          }
        )

      assert event.original_exception == %RuntimeError{message: "Discord unreachable"}
    end

    test "captures explicit Logger errors with context" do
      payload = %{
        "type" => 2,
        "data" => %{"name" => "ping"},
        "member" => %{"user" => %{"id" => "42", "username" => "alice"}}
      }

      Kingdombot.Sentry.set_interaction_context(payload, source: :gateway)

      log =
        capture_log(fn ->
          Logger.error("Discord API failed")
        end)

      assert log =~ "Discord API failed"

      assert_sentry_report(:event,
        message: %{formatted: "Discord API failed"},
        tags: %{"discord.command" => "ping", "discord.source" => "gateway"},
        user: %{id: "42"}
      )
    end
  end
end
