import Config

# For development, we disable any cache and enable
# debugging and code reloading.
config :kingdombot, KingdombotWeb.Endpoint,
  # Binding to loopback ipv4 address prevents access from other machines.
  # Change to `ip: {0, 0, 0, 0}` to allow access from other machines.
  http: [ip: {127, 0, 0, 1}],
  check_origin: false,
  code_reloader: true,
  debug_errors: true,
  secret_key_base: "767lopXNAUQa8OwIzgw44cYsYuhyVAeX28cR0fuNtylY8hk0jzl3dOxHSSj6ba13"

# Local development pairs the Fly origin (http://127.0.0.1:4000) with the
# Solid dev server (http://localhost:3000) for accounts and the dashboard.
# Override with DASHBOARD_URL / ACCOUNTS_URL to use a tunnel.
config :kingdombot,
  dashboard_url: "http://localhost:3000/dash",
  accounts_url: "http://localhost:3000",
  status_url: "http://127.0.0.1:4000/",
  oauth_callback_base_url: "http://127.0.0.1:4000"

# Do not include metadata nor timestamps in development logs
config :logger, :default_formatter, format: "[$level] $message\n"

# Set a higher stacktrace during development. Avoid configuring such
# in production as building large stacktraces may be expensive.
config :phoenix, :stacktrace_depth, 20

# Initialize plugs at runtime for faster development compilation
config :phoenix, :plug_init_mode, :runtime

config :phoenix_live_view,
  # Include debug annotations and locations in rendered markup.
  # Changing this configuration will require mix clean and a full recompile.
  debug_heex_annotations: true,
  debug_attributes: true,
  # Enable helpful, but potentially expensive runtime checks
  enable_expensive_runtime_checks: true
