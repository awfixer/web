defmodule KingdombotWeb.Router do
  use KingdombotWeb, :router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :put_root_layout, html: {KingdombotWeb.Layouts, :root}
    plug :put_secure_browser_headers
  end

  pipeline :status_auth do
    plug KingdombotWeb.Plugs.RequireBetterAuth
  end

  pipeline :api do
    plug :accepts, ["json"]
  end

  pipeline :bot_api do
    plug KingdombotWeb.Plugs.BotServiceAuth
  end

  # Status page: gated by the shared Better Auth session (accounts.acw.rest).
  scope "/", KingdombotWeb do
    pipe_through [:browser, :status_auth]

    get "/", PageController, :home
  end

  scope "/", KingdombotWeb do
    pipe_through :api

    # Kept dependency-free and outside authentication so Fly.io health checks
    # and uptime monitors can always reach it.
    get "/health", HealthController, :show
  end

  # Bot API called by the dashboard Worker on Cloudflare with HMAC service auth.
  scope "/api/bot", KingdombotWeb.Api do
    pipe_through :api

    get "/status", BotController, :status
  end

  scope "/api/bot", KingdombotWeb.Api do
    pipe_through [:api, :bot_api]

    get "/users/:discord_id", BotController, :show_user
    post "/users/:discord_id/links/:provider/start", BotController, :start_link
    delete "/users/:discord_id/links/:provider", BotController, :delete_link
  end

  # Stateless OAuth callbacks for bot-owned provider links (Spotify, GitHub).
  # The signed state carries the Discord user id; the flow is only started via
  # the Better Auth-gated dashboard Worker.
  scope "/auth", KingdombotWeb do
    pipe_through :browser

    get "/:provider/callback", OAuthCallbackController, :callback
  end

  # Discord interactions are delivered here by the Cloudflare Worker in edge/.
  # The controller verifies Discord's signature against the raw body itself.
  scope "/api/discord", KingdombotWeb do
    post "/interactions", DiscordInteractionsController, :create
  end
end
