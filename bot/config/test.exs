import Config

# We don't run a server during test. If one is required,
# you can enable the server option below.
config :kingdombot, KingdombotWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4002],
  secret_key_base: "KRq3I/OXZBgupR/yuul7kOpH9f5YY7Il7zdLMC6eaB6zmivLxeRU4F6+Gcqi/S00",
  server: false

# Never start the Discord gateway connection in tests.
config :kingdombot,
  start_discord_bot: false,
  database_url: nil,
  logs_database_url: nil,
  accounts_store: :memory,
  role_keeper_store: :memory,
  quarantine_store: :memory,
  quarantine_role_id: nil,
  verification_store: :memory,
  verified_role_id: nil,
  verification_exempt_role_id: nil,
  verification_kick_grace_seconds: 86_400,
  redis: nil,
  discord_public_key: "ad3ecf4cda05d4856dd9a068290baf3faf4fc78ccee080dfd713bf59b17e7f62",
  discord_guild_id: "123456789012345678",
  discord_api: Kingdombot.TestDiscordApi,
  http_adapter: Kingdombot.TestHTTP,
  dashboard_url: "https://dash.acw.rest",
  accounts_url: "https://accounts.acw.rest",
  status_url: "https://discordbot.acw.rest/",
  oauth_callback_base_url: "https://discordbot.acw.rest",
  bot_api_secret: "test-bot-api-secret-0123456789abcdef",
  spotify_playback_cache_seconds: 0,
  discord_client_id: "test-discord-client-id",
  discord_client_secret: "test-discord-client-secret",
  spotify_client_id: "test-spotify-client-id",
  spotify_client_secret: "test-spotify-client-secret",
  github_client_id: "test-github-client-id",
  github_client_secret: "test-github-client-secret"

# Print only warnings and errors during test
config :logger, level: :warning

# Keep Sentry isolated per test via Sentry.Test; tests opt into event capture
# with Sentry.Test.setup_sentry/1 and never contact the real Sentry API.
config :sentry,
  test_mode: true,
  dsn: nil,
  environment_name: "test",
  release: "kingdombot@test"

# Better Stack OTLP endpoints are disabled in tests unless a test explicitly
# configures the exporter; traces never leave the VM.
config :kingdombot, :betterstack_telemetry,
  endpoint: nil,
  token: nil,
  environment: "test",
  release: "kingdombot@test",
  service_name: "kingdombot"

config :opentelemetry,
  span_processor: :simple,
  traces_exporter: :none,
  sampler: :always_on,
  text_map_propagators: [:trace_context, :baggage]

# Initialize plugs at runtime for faster test compilation
config :phoenix, :plug_init_mode, :runtime

# Enable helpful, but potentially expensive runtime checks
config :phoenix_live_view,
  enable_expensive_runtime_checks: true

# Sort query params output of verified routes for robust url comparisons
config :phoenix,
  sort_verified_routes_query_params: true
