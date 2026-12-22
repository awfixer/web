defmodule KingdombotWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :kingdombot

  # Serve static files from priv/static. There is no asset build pipeline:
  # app.css is checked in directly to keep the Fly.io release small and fast.
  plug Plug.Static,
    at: "/",
    from: :kingdombot,
    gzip: false,
    only: KingdombotWeb.static_paths(),
    raise_on_missing_only: code_reloading?

  # Code reloading can be explicitly enabled under the
  # :code_reloader configuration of your endpoint.
  if code_reloading? do
    plug Phoenix.CodeReloader
  end

  plug Plug.RequestId
  plug Plug.Telemetry, event_prefix: [:phoenix, :endpoint]

  # Skips body parsing for Discord interactions, which must be verified
  # against the exact raw request body.
  plug KingdombotWeb.Parsers

  # Adds scrubbed request data and request IDs to Sentry events and traces.
  plug Sentry.PlugContext
  plug KingdombotWeb.Plugs.SentryCleanup

  plug Plug.Head
  plug KingdombotWeb.Router
end
