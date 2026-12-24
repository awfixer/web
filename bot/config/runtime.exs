import Config

# config/runtime.exs is executed for all environments, including
# during releases. It is executed after compilation and before the
# system starts, so it is typically used to load production configuration
# and secrets from environment variables or elsewhere. Do not define
# any compile-time configuration in here, as it won't be applied.

# ## Using releases
#
# If you use `mix release`, you need to explicitly enable the server
# by passing the PHX_SERVER=true when you start it:
#
#     PHX_SERVER=true bin/kingdombot start
#
# The release server script in rel/overlays/bin/server sets this automatically.
if System.get_env("PHX_SERVER") do
  config :kingdombot, KingdombotWeb.Endpoint, server: true
end

config :kingdombot, KingdombotWeb.Endpoint,
  http: [port: String.to_integer(System.get_env("PORT", "4000"))]

get_env = fn name ->
  case System.get_env(name) do
    value when value in [nil, ""] -> nil
    value -> value
  end
end

require_env = fn name, hint ->
  get_env.(name) ||
    raise """
    environment variable #{name} is missing.
    #{hint}
    """
end

discord_token = get_env.("DISCORD_TOKEN")
discord_public_key = get_env.("DISCORD_PUBLIC_KEY")
discord_guild_id = get_env.("DISCORD_GUILD_ID")
# Role commands can mint ADMINISTRATOR roles: without an explicit owner id in
# production the bot must fail closed, not fall back to a hardcoded id.
discord_owner_id = get_env.("DISCORD_OWNER_ID")

if discord_owner_id == nil and config_env() == :prod do
  raise "DISCORD_OWNER_ID is required in production: /create-role can grant ADMINISTRATOR."
end

bot_api_secret = get_env.("BOT_API_SECRET")
accounts_url = get_env.("ACCOUNTS_URL")
status_url = get_env.("STATUS_URL")
oauth_callback_base_url = get_env.("OAUTH_CALLBACK_BASE_URL")
sticky_roles_file = get_env.("STICKY_ROLES_FILE")
quarantine_file = get_env.("QUARANTINE_FILE")
accounts_file = get_env.("ACCOUNTS_FILE")
database_url = get_env.("DATABASE_URL")
logs_database_url = get_env.("LOGS_DATABASE_URL")
upstash_redis_rest_url = get_env.("UPSTASH_REDIS_REST_URL")
upstash_redis_rest_token = get_env.("UPSTASH_REDIS_REST_TOKEN")
dashboard_url = get_env.("DASHBOARD_URL")

spotify_playback_cache_seconds =
  case get_env.("SPOTIFY_PLAYBACK_CACHE_SECONDS") do
    nil ->
      nil

    value ->
      case Integer.parse(String.trim(value)) do
        {seconds, ""} when seconds >= 0 ->
          seconds

        _ ->
          raise "SPOTIFY_PLAYBACK_CACHE_SECONDS must be a non-negative integer, got: #{inspect(value)}"
      end
  end

discord_client_id = get_env.("DISCORD_CLIENT_ID") || get_env.("CLIENT_ID")
discord_client_secret = get_env.("DISCORD_CLIENT_SECRET") || get_env.("CLIENT_SECRET")
spotify_client_id = get_env.("SPOTIFY_CLIENT_ID")
spotify_client_secret = get_env.("SPOTIFY_CLIENT_SECRET")
github_client_id = get_env.("GITHUB_CLIENT_ID")
github_client_secret = get_env.("GITHUB_CLIENT_SECRET")
betterstack_dsn = get_env.("BETTERSTACK_DSN")
betterstack_release = get_env.("BETTERSTACK_RELEASE")
betterstack_otel_endpoint = get_env.("BETTERSTACK_OTEL_ENDPOINT")
betterstack_otel_token = get_env.("BETTERSTACK_OTEL_TOKEN")

default_environment =
  case config_env() do
    :prod -> "production"
    :dev -> "development"
    :test -> "test"
  end

betterstack_environment = get_env.("BETTERSTACK_ENVIRONMENT") || default_environment

parse_trace_sample_rate = fn raw, default ->
  case raw do
    nil ->
      default

    value ->
      case Float.parse(String.trim(value)) do
        {rate, ""} when rate >= 0.0 and rate <= 1.0 ->
          rate

        _ ->
          raise "BETTERSTACK_TRACES_SAMPLE_RATE must be a number between 0.0 and 1.0, got: #{inspect(value)}"
      end
  end
end

discord_trigger_channel_ids =
  get_env.("DISCORD_TRIGGER_CHANNEL_IDS") || get_env.("DISCORD_TRIGGER_CHANNEL_ID")

quarantine_role_id =
  case get_env.("QUARANTINE_ROLE_ID") do
    nil ->
      nil

    value ->
      case Integer.parse(String.trim(value)) do
        {id, ""} when id > 0 ->
          id

        _other ->
          raise "QUARANTINE_ROLE_ID must be a positive Discord role ID, got: #{inspect(value)}"
      end
  end

parse_discord_id = fn name ->
  case get_env.(name) do
    nil ->
      nil

    value ->
      case Integer.parse(String.trim(value)) do
        {id, ""} when id > 0 ->
          id

        _other ->
          raise "#{name} must be a positive Discord ID, got: #{inspect(value)}"
      end
  end
end

# The Verified role is fixed server configuration (hard-coded in
# Kingdombot.Discord.ServerLayout); tests may still override it to nil.
verified_role_id =
  if config_env() == :test do
    parse_discord_id.("DISCORD_VERIFIED_ROLE_ID")
  else
    1_543_709_648_232_775_710
  end

verification_exempt_role_id = parse_discord_id.("DISCORD_VERIFY_EXEMPT_ROLE_ID")

verification_kick_grace_seconds =
  case get_env.("DISCORD_KICK_UNVERIFIED_GRACE_HOURS") do
    nil ->
      86_400

    value ->
      case Integer.parse(String.trim(value)) do
        {hours, ""} when hours >= 0 ->
          hours * 3600

        _other ->
          raise "DISCORD_KICK_UNVERIFIED_GRACE_HOURS must be a non-negative integer, got: #{inspect(value)}"
      end
  end

config :kingdombot,
  discord_trigger_channel_ids: discord_trigger_channel_ids,
  discord_owner_id: discord_owner_id,
  sticky_roles_file: sticky_roles_file,
  quarantine_file: quarantine_file,
  quarantine_role_id: quarantine_role_id,
  logs_database_url: logs_database_url,
  verified_role_id: verified_role_id,
  verification_exempt_role_id: verification_exempt_role_id,
  verification_kick_grace_seconds: verification_kick_grace_seconds,
  accounts_file: accounts_file

unless config_env() == :test do
  sentry_config = [
    dsn: betterstack_dsn,
    environment_name: betterstack_environment
  ]

  sentry_config =
    if betterstack_release do
      Keyword.put(sentry_config, :release, betterstack_release)
    else
      sentry_config
    end

  config :sentry, sentry_config

  config :kingdombot, :betterstack_telemetry,
    endpoint: betterstack_otel_endpoint,
    token: betterstack_otel_token,
    environment: betterstack_environment,
    release: betterstack_release,
    service_name: "kingdombot"

  if betterstack_otel_endpoint && betterstack_otel_token do
    default_traces_sample_rate = if config_env() == :prod, do: 0.2, else: 1.0

    resource =
      %{
        "service.name" => "kingdombot",
        "service.namespace" => "acw-rest",
        "deployment.environment.name" => betterstack_environment
      }
      |> then(fn resource ->
        if betterstack_release do
          Map.put(resource, "service.version", betterstack_release)
        else
          resource
        end
      end)

    config :opentelemetry,
      span_processor: :batch,
      traces_exporter: :otlp,
      sampler:
        {:parent_based,
         %{
           root:
             {:trace_id_ratio_based,
              parse_trace_sample_rate.(
                get_env.("BETTERSTACK_TRACES_SAMPLE_RATE"),
                default_traces_sample_rate
              )}
         }},
      resource: resource

    config :opentelemetry_exporter,
      otlp_protocol: :http_protobuf,
      otlp_traces_endpoint: String.trim_trailing(betterstack_otel_endpoint, "/") <> "/v1/traces",
      otlp_traces_headers: [{"authorization", "Bearer #{betterstack_otel_token}"}]
  else
    config :opentelemetry, traces_exporter: :none
  end
end

# Allow environment variables to override config/{dev,test}.exs values locally.
# Tests stay hermetic and never connect to Discord using shell/.env secrets.
if config_env() != :test do
  config :kingdombot,
    discord_client_id: discord_client_id,
    discord_client_secret: discord_client_secret,
    spotify_client_id: spotify_client_id,
    spotify_client_secret: spotify_client_secret,
    github_client_id: github_client_id,
    github_client_secret: github_client_secret

  if discord_public_key do
    config :kingdombot, discord_public_key: discord_public_key
  end

  if discord_guild_id do
    config :kingdombot, discord_guild_id: discord_guild_id
  end

  if dashboard_url do
    config :kingdombot, dashboard_url: dashboard_url
  end

  if accounts_url do
    config :kingdombot, accounts_url: accounts_url
  end

  if status_url do
    config :kingdombot, status_url: status_url
  end

  if oauth_callback_base_url do
    config :kingdombot, oauth_callback_base_url: oauth_callback_base_url
  end

  if bot_api_secret do
    config :kingdombot, bot_api_secret: bot_api_secret
  end

  if is_integer(spotify_playback_cache_seconds) do
    config :kingdombot, spotify_playback_cache_seconds: spotify_playback_cache_seconds
  end

  if database_url do
    config :kingdombot,
      database_url: database_url,
      accounts_store: :postgres,
      role_keeper_store: :postgres,
      quarantine_store: :postgres,
      verification_store: :postgres
  end

  if upstash_redis_rest_url && upstash_redis_rest_token do
    config :kingdombot, redis: %{url: upstash_redis_rest_url, token: upstash_redis_rest_token}
  end
end

# Nostrum is started explicitly by Kingdombot.Application only when a token is
# configured. These options are shared by all environments.
nostrum_options = [
  ffmpeg: false,
  youtubedl: false,
  streamlink: false,
  # The REST runtime starts on every Machine; the gateway shard is opened
  # explicitly by the Redis leader through Kingdombot.Discord.Gateway so two
  # Machines never connect to the Discord gateway at once.
  num_shards: :manual,
  gateway_intents: [
    :guilds,
    :guild_members,
    :guild_messages,
    :guild_moderation,
    :message_content
  ]
]

if config_env() == :prod do
  secret_key_base =
    require_env.(
      "SECRET_KEY_BASE",
      "You can generate one by calling: mix phx.gen.secret"
    )

  host = get_env.("PHX_HOST") || "discordbot.acw.rest"

  discord_token =
    discord_token ||
      require_env.(
        "DISCORD_TOKEN",
        "Set it with: fly secrets set DISCORD_TOKEN=..."
      )

  discord_public_key =
    discord_public_key ||
      require_env.(
        "DISCORD_PUBLIC_KEY",
        "Set it with: fly secrets set DISCORD_PUBLIC_KEY=..."
      )

  discord_guild_id =
    discord_guild_id ||
      require_env.(
        "DISCORD_GUILD_ID",
        "Set it with: fly secrets set DISCORD_GUILD_ID=..."
      )

  database_url =
    database_url ||
      require_env.(
        "DATABASE_URL",
        "Set the Neon Postgres connection string with: fly secrets set DATABASE_URL=..."
      )

  upstash_redis_rest_url =
    upstash_redis_rest_url ||
      require_env.(
        "UPSTASH_REDIS_REST_URL",
        "Set the Upstash Redis REST URL with: fly secrets set UPSTASH_REDIS_REST_URL=..."
      )

  upstash_redis_rest_token =
    upstash_redis_rest_token ||
      require_env.(
        "UPSTASH_REDIS_REST_TOKEN",
        "Set the Upstash Redis REST token with: fly secrets set UPSTASH_REDIS_REST_TOKEN=..."
      )

  config :kingdombot, KingdombotWeb.Endpoint,
    url: [host: host, port: 443, scheme: "https"],
    http: [
      # Bind on all IPv6 interfaces. Fly.io routes private and public traffic
      # to the Machine over IPv6 as well as IPv4.
      ip: {0, 0, 0, 0, 0, 0, 0, 0}
    ],
    secret_key_base: secret_key_base

  config :kingdombot,
    start_discord_bot: true,
    discord_public_key: discord_public_key,
    discord_guild_id: discord_guild_id,
    database_url: database_url,
    accounts_store: :postgres,
    role_keeper_store: :postgres,
    verification_store: :postgres,
    redis: %{url: upstash_redis_rest_url, token: upstash_redis_rest_token},
    dashboard_url: dashboard_url || "https://dash.acw.rest",
    accounts_url: accounts_url || "https://accounts.acw.rest",
    status_url: status_url || "https://#{host}/",
    oauth_callback_base_url: oauth_callback_base_url || "https://#{host}",
    bot_api_secret: bot_api_secret

  config :nostrum, [token: discord_token] ++ nostrum_options
else
  # Locally, start the gateway bot only when a token is available so the web
  # app and test suite can run without Discord credentials. Tests always leave
  # the gateway disabled so shell/.env secrets cannot leak into ExUnit.
  if config_env() == :test do
    config :kingdombot, start_discord_bot: false
  else
    if discord_token do
      config :kingdombot, start_discord_bot: true
      config :nostrum, [token: discord_token] ++ nostrum_options
    else
      config :kingdombot, start_discord_bot: false
    end
  end
end
