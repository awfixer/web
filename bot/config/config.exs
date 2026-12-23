# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :kingdombot,
  generators: [timestamp_type: :utc_datetime]

# Configure the endpoint
config :kingdombot, KingdombotWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [html: KingdombotWeb.ErrorHTML, json: KingdombotWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Kingdombot.PubSub

# Discord bot defaults. Runtime values are loaded from environment
# variables in config/runtime.exs.
config :kingdombot,
  start_discord_bot: false,
  discord_public_key: nil,
  discord_guild_id: nil,
  # discord_owner_id is unset here on purpose: the Owner module's default
  # covers local dev only, and production must set DISCORD_OWNER_ID
  # explicitly (runtime.exs raises when it is missing).
  discord_api: Kingdombot.Discord.DiscordApi,
  sticky_roles_file: nil,
  accounts_file: nil,
  discord_trigger_channel_ids: nil,
  responses_file: nil,
  dashboard_url: nil,
  accounts_url: nil,
  status_url: nil,
  oauth_callback_base_url: nil,
  bot_api_secret: nil,
  discord_client_id: nil,
  discord_client_secret: nil,
  spotify_client_id: nil,
  spotify_client_secret: nil,
  github_client_id: nil,
  github_client_secret: nil,
  http_adapter: Kingdombot.HTTP.Finch,
  spotify_playback_cache_seconds: 5

# Sentry error/log/metric reporting and OpenTelemetry tracing.
# DSN, environment, release, and trace sampling are resolved at runtime in
# runtime.exs. Callbacks scrub credentials and other sensitive values before
# telemetry leaves the app.
config :sentry,
  release: "kingdombot@#{Mix.Project.config()[:version]}",
  environment_name: "production",
  before_send: {Kingdombot.Sentry, :before_send},
  before_send_log: {Kingdombot.Sentry, :before_send_log},
  before_send_metric: {Kingdombot.Sentry, :before_send_metric},
  scrubber: [
    param_keys: [
      "signature",
      "x-signature-ed25519",
      "x-signature-timestamp",
      "code",
      "state"
    ]
  ],
  integrations: [
    telemetry: [report_handler_failures: true]
  ],
  logs: [
    level: :info,
    # Phoenix/Bandit/Plug request logs are noisy; errors from Bandit still
    # flow through capture_excluded_domains so unhandled HTTP exceptions are
    # reported as Sentry error events.
    excluded_domains: [:sentry, :bandit, :cowboy, :phoenix, :plug, :telemetry_poller],
    metadata: [
      :request_id,
      :discord_source,
      :discord_interaction_type,
      :discord_command,
      :discord_guild_id,
      :discord_channel_id,
      :discord_user_id,
      :discord_role_id,
      :discord_operation,
      :discord_response_type
    ],
    capture_log_messages: true,
    capture_level: :error,
    capture_metadata: [
      :request_id,
      :discord_source,
      :discord_command,
      :discord_guild_id,
      :discord_user_id,
      :discord_operation
    ],
    capture_excluded_domains: [:cowboy, :sentry]
  ],
  traces_ignore_http_status_codes: [404]

# OpenTelemetry tracing is exported to Sentry by the Elixir SDK's span
# processor and sampler. The Sentry propagator continues traces across the
# Cloudflare Worker -> Fly.io boundary.
config :opentelemetry,
  span_processor: {Sentry.OpenTelemetry.SpanProcessor, []},
  sampler: {Sentry.OpenTelemetry.Sampler, []},
  text_map_propagators: [:trace_context, :baggage, Sentry.OpenTelemetry.Propagator]

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
