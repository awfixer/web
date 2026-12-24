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
  database_url: nil,
  accounts_store: :memory,
  role_keeper_store: :memory,
  quarantine_store: :memory,
  quarantine_role_id: nil,
  redis: nil,
  sticky_roles_file: nil,
  accounts_file: nil,
  quarantine_file: nil,
  discord_trigger_channel_ids: nil,
  responses_file: nil,
  dashboard_url: nil,
  accounts_url: nil,
  status_url: nil,
  oauth_callback_base_url: nil,
  bot_api_secret: nil,
  logs_database_url: nil,
  discord_client_id: nil,
  discord_client_secret: nil,
  spotify_client_id: nil,
  spotify_client_secret: nil,
  github_client_id: nil,
  github_client_secret: nil,
  http_adapter: Kingdombot.HTTP.Finch,
  spotify_playback_cache_seconds: 5

# Better Stack Error tracking (Sentry-compatible DSN) + OpenTelemetry traces.
# The Sentry SDK is used only for error reporting: logs and metrics are
# exported as OTLP by Kingdombot.Telemetry.Exporter. DSN, environment, release,
# trace sampling, and OTLP endpoint/token are resolved at runtime in
# runtime.exs.
config :sentry,
  release: "kingdombot@#{Mix.Project.config()[:version]}",
  environment_name: "production",
  before_send: {Kingdombot.Sentry, :before_send},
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
    # Error/crash capture only: keeping `logs` attaches the Sentry logger
    # handler (crashes and Logger.error events), while omitting `level`
    # disables Sentry structured logs (logs go to Better Stack via OTLP).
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
  ]

# W3C trace context propagation continues traces across the Cloudflare Worker
# -> Fly.io boundary into Better Stack. The exporter/processor/sampler are
# configured in runtime.exs when BETTERSTACK_OTEL_ENDPOINT/TOKEN are set.
config :opentelemetry,
  text_map_propagators: [:trace_context, :baggage]

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
