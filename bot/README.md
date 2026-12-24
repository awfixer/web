# Kingdombot (`bot/`)

A Discord bot for one server, built with Elixir, Phoenix, and Nostrum, deployed
to Fly.io with a Cloudflare Worker handling Discord's HTTP interactions endpoint
at the edge. It lives in the `acwrest` repository alongside the Solid site that
now owns the account surfaces:

- Status page: **https://discordbot.acw.rest** (gated by the shared Better Auth
  session on `accounts.acw.rest`)
- Bot API + Fly origin: **https://kingdombot.fly.dev**
- Accounts: **https://accounts.acw.rest** (Solid app in `../src`)
- Dashboard: **https://dash.acw.rest** (Solid app in `../src`; the old
  `dash.bot.acw.rest` Phoenix dashboard is retired)

```
Discord Gateway (WebSocket)
        │
        ▼
Fly.io Machine ── Nostrum consumer (events, slash command registration)
  Phoenix / Bandit
  ├── GET  /                         gated status page (Better Auth session check)
  ├── GET  /health                   Fly.io health check + JSON status (public)
  ├── GET  /auth/:provider/callback  stateless bot-owned OAuth callbacks
  ├── GET  /api/bot/status           runtime status JSON
  ├── GET  /api/bot/users/:id        membership + linked providers + playback (HMAC)
  ├── POST /api/bot/users/:id/links/:provider/start   signed OAuth state (HMAC)
  ├── DELETE /api/bot/users/:id/links/:provider       unlink (HMAC)
  └── POST /api/discord/interactions verifies signature, handles commands
        ▲
        │ verified interaction forwarded unchanged (raw body + signature headers)
        │ GET/HEAD proxied (status page, static assets, OAuth callbacks)
Cloudflare Worker (edge/)
  ├── POST /interactions  verifies Ed25519 signature, answers PING, forwards commands
  ├── GET  /health        edge health check
  └── GET/HEAD /*         proxies to Fly (status page, assets, OAuth callbacks)
        ▲
        │
Discord Interactions Endpoint URL / browser
```

## Why this split

- **Fly.io** runs three always-on small Machines behind Fly Proxy. Any Machine
  serves the Phoenix web endpoint, bot API, status page, and HTTP interactions;
  a single Machine is elected by an Upstash Redis lease to own the one Nostrum
  gateway connection. Linked accounts and sticky roles are shared through Neon
  Postgres (`bot_accounts` / `bot_sticky_roles`); there are no Fly volumes.
- **Cloudflare Workers** is the public Discord interactions endpoint. It rejects
  invalid requests at the edge, answers Discord's `PING` validation without
  waking the origin, and forwards verified interactions to Fly with the original
  raw body and signature headers intact.
- **Defense in depth**: Discord signatures are verified both at the Worker and
  in Phoenix. The Worker is not trusted with a shared secret; it only relays the
  original Discord-signed request.
- **Accounts and dashboard live in the Solid app** (`../src`): Better Auth on
  `accounts.acw.rest` owns sign-in, passkey MFA, and step-up; the dashboard on
  `dash.acw.rest` merges the old `/account` content with the bot's linked
  accounts and status. The bot exposes only a service-authenticated JSON API to
  that dashboard. The bot no longer has its own login, session cookie, or
  dashboard templates.
- **Optimized for Fly.io**: multi-stage Docker release image, three
  `shared-cpu-1x` / 512 MB Machines with swap, always-on (`auto_stop_machines =
  "off"`), rolling deploys (`max_unavailable = 1`) so at least two Machines keep
  serving HTTP while one is replaced, a Redis lease so only one gateway session
  runs, IPv6 bind, `/health` excluded from forced HTTPS redirects, and no
  Node/asset build pipeline. Static assets are a single checked-in CSS file.

## Project layout

```
config/                    runtime + compile-time config (env vars in runtime.exs)
lib/kingdombot/
  application.ex           supervision tree; starts OTel tracing, optional Postgres pool, and gateway leadership
  status.ex                local runtime status + cached shared gateway status from Redis
  db.ex                    Postgrex pool wrapper for Neon Postgres
  redis.ex                 Upstash Redis REST client + atomic lease helpers
  sentry.ex                error scrubbing/context helpers + OTel span/metric wrappers
  telemetry/
    exporter.ex            OTLP log/metric batching and export to Better Stack
    payload.ex             OTLP/protobuf builders + scrubbing
    logger_handler.ex      Erlang :logger handler forwarding to the exporter
  bot_api.ex               HMAC request verification + signed stateless OAuth state
  http.ex                  shared outbound HTTP facade (adapter configured for tests)
  music.ex                 Spotify token refresh + currently-playing orchestration
  accounts.ex              linked-account store (Neon Postgres in prod, memory/JSON locally), tokens encrypted
  accounts/
    better_auth.ex         validates the shared Better Auth session cookie
    token_vault.ex         AES-256-GCM encryption for OAuth tokens at rest
    oauth.ex               shared OAuth URL/JSON/error helpers
    provider.ex            provider behaviour
    providers.ex           provider registry (Spotify, GitHub)
    discord.ex             Discord OAuth client
    spotify.ex             Spotify OAuth + currently-playing API
    github.ex              GitHub OAuth + profile API
  discord/
    runtime.ex             starts Nostrum REST runtime on every Machine (num_shards: :manual)
    gateway.ex             connects/stops the single Nostrum shard + consumer on the elected leader
    gateway_leader.ex      Upstash Redis lease election for the single gateway connection
    consumer.ex            Nostrum gateway consumer; registers commands, sends auto-replies
    commands.ex            slash command definitions + handlers
    track_commands.ex      /track, /album, /artist handlers and embeds
    interactions.ex        maps interaction payloads to Discord responses
    signature.ex           Ed25519 verification for HTTP interactions
    triggers.ex            loads/matches priv/discord/responses.json trigger phrases
    auto_responder.ex      eligibility + channel/guild filters for message auto-replies
    spam_trap.ex           spam-trap notice + ban-on-message handler for channel 1585197925989097623
    owner.ex               server-owner-only interaction access check
    permissions.ex         all 52 Discord role permissions + common presets
    role_commands.ex       /create-role and /manage-role modals + handlers
    role_keeper.ex         sticky role assignments (Neon Postgres in prod, memory/JSON locally)
    role_enforcer.ex       restores sticky roles on member updates/rejoin/READY
    moderation_commands.ex /quarantine, /unquarantine, /timeout, /automod slash commands
    auto_moderation.ex     full Auto Moderation rules, recommended presets, gateway action events
    quarantine.ex          role-based quarantine (saved roles, channel locks, timeout, enforce/release)
    quarantine_store.ex    active quarantines (Neon Postgres in prod, memory/JSON locally)
    moderation_log.ex      shared moderator-only audit channel (1536934922831401125)
    server_layout.ex       hard-coded server IDs: Verify category/channel, Verified/tier roles + rules
    verify_channel.ex      Verify channel embed + ensure-posted on READY
    discord_api.ex         Discord REST wrapper for moderation, roles, messages, members
    ids.ex                 Discord snowflake parsing helpers
lib/kingdombot_web/
  endpoint.ex              Bandit endpoint + static files (no cookie session)
  parsers.ex               skips body parsing for the signed interactions route
  router.ex                status, health, bot API, OAuth callback, interactions routes
  plugs/bot_service_auth.ex        HMAC service auth for /api/bot/users/*
  plugs/require_better_auth.ex     gates the status page behind Better Auth
  plugs/sentry_cleanup.ex          clears per-request error/logger context before responses leave
  controllers/api/bot_controller.ex        bot API
  controllers/oauth_callback_controller.ex stateless provider callbacks
  controllers/                     page, health, Discord interactions, errors
  controllers/page_html/           acw-styled status page template
vendor/nostrum/            vendored Nostrum Discord client (MIT, based on 0.10.4; path dep)
priv/discord/responses.json  phrase → response list JSON file
priv/sql/001_bot_state.sql Neon Postgres schema for bot_accounts + bot_sticky_roles
priv/sql/002_bot_quarantine.sql Neon Postgres schema for bot_quarantines
priv/static/assets/        app.css (acw design tokens), spotify-icon.png
edge/                      Cloudflare Worker (TypeScript, Wrangler, Vitest)
  src/app.ts               interactions verification + GET/HEAD origin proxy
  src/betterstack.ts       Better Stack error options, interaction metadata, redaction
  src/telemetry.ts         per-request OTLP metrics export to Better Stack
  src/tracing.ts           Cloudflare custom spans + W3C traceparent propagation
Dockerfile                 multi-stage Fly.io release image
fly.toml                   3 always-on Machines, rolling deploy, no volumes
rel/overlays/bin/server    sets PHX_SERVER=true and starts the release
```

## Prerequisites

- Elixir 1.18+ (Docker image and CI use Elixir 1.20.5 / OTP 29.2.1)
- Node.js 24+ for the Worker in `edge/`
- `flyctl` and `wrangler` for deployment
- The Solid app in `..` for local accounts (`http://localhost:3000`) and the
  dashboard (`http://localhost:3000/dash`)

## Local development

### Phoenix app + bot

```bash
mix setup
cp .env.example .env
# Fill in values, then:
set -a; source .env; set +a
mix phx.server
```

Open http://127.0.0.1:4000 for the status page (sign in through the Solid app
on http://localhost:3000 first) and http://127.0.0.1:4000/health for JSON
status.

- Without `DISCORD_TOKEN`, the Phoenix app runs normally and Nostrum stays off
  (the status page shows "Gateway disabled").
- With `DISCORD_TOKEN` set, Nostrum starts, connects to the gateway, registers
  global slash commands on READY (and clears legacy guild-scoped commands when
  `DISCORD_GUILD_ID` is set), and listens for messages to run automatic
  responses.
- Without OAuth credentials, the bot API still runs; provider starts report
  "not configured". Set `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` (or local
  `.env` `CLIENT_ID` / `CLIENT_SECRET`), `SPOTIFY_CLIENT_ID` /
  `SPOTIFY_CLIENT_SECRET`, and `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`.
- Set `BOT_API_SECRET` (same value as the Worker's `BOT_API_SECRET` in the
  Solid app's `.env`) so the dashboard can call `/api/bot/users/*`.
- Production state is shared across Machines: sticky roles and linked accounts
  live in Neon Postgres (`DATABASE_URL`), and the gateway leader lease/status
  live in Upstash Redis (`UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`).
  Local dev without `DATABASE_URL` falls back to memory or the optional JSON
  files.

### Automatic responses (JSON triggers)

`priv/discord/responses.json` maps a trigger word or phrase to a list of
responses. One is chosen at random when a message matches:

```json
{
  "hello": ["Hello there!", "Hey! Welcome to the kingdom."],
  "good morning": ["Good morning!", "Morning, kingdom!"]
}
```

Behavior:

- Matching is case-insensitive and phrase whitespace is flexible.
- Triggers match on whole-word boundaries (`hi` matches "hi there" but not
  "this").
- One random matching trigger and one of its responses is sent to the same
  channel. Multiple triggers in one message pick one trigger at random.
- Bots, webhooks, direct messages, and messages from other guilds are ignored.
- By default replies work in any channel in `DISCORD_GUILD_ID`. Set
  `DISCORD_TRIGGER_CHANNEL_ID` (or a comma-separated
  `DISCORD_TRIGGER_CHANNEL_IDS`) to restrict auto-replies to specific channel
  IDs.
- In local development, edit the JSON and run
  `Kingdombot.Discord.Triggers.reload()` in IEx (or restart the server). In
  production, commit the JSON change and redeploy.
- Each response must be a non-empty string of at most 2000 characters. Invalid
  JSON or entries are logged at boot and the bot runs with no triggers rather
  than crashing.

The gateway requests `:message_content` (a privileged intent), so **Message
Content Intent** must stay enabled in the Discord Developer Portal.

### Spam trap channel

Channel `1585197925989097623` is a hard-coded spam trap
(`Kingdombot.Discord.SpamTrap`). On gateway READY the bot makes sure its
Components V2 warning notice is posted there; it checks recent channel history
first so restarts and gateway failover do not duplicate the notice. Any
non-bot, non-webhook message sent in the channel bans the author immediately
with no appeal path, and the channel is excluded from automatic replies. Each
successful ban is logged as a Components V2 message in the shared
moderator-only audit channel `1536934922831401125` (`ModerationLog.channel_id/0`,
also used for quarantine/unquarantine, timeout, and Auto Moderation execution
logs). The bot needs `BAN_MEMBERS` and permission to
send messages in that log channel.

### Bot presence

On gateway READY/RESUMED the bot sets its presence to **Do Not Disturb** with
the activity **Watching You** (`Kingdombot.Discord.Presence`). The status and
activity are hard-coded in that module (no database); Discord only keeps the
presence while a gateway session sets it, so the bot re-applies it on every
READY/RESUMED and only casts to sessions in Nostrum's `:connected` state.

### Global, user-installable app commands

The app supports both **Guild Install** and **User Install** installation
contexts (`integration_types_config` keys `"0"` and `"1"` on
`PATCH /applications/@me`). Commands are registered globally on gateway READY
(`PUT /applications/{id}/commands`) because user-installable commands must be
global; READY also clears legacy guild-scoped copies in `DISCORD_GUILD_ID`.
Global command changes can take Discord up to an hour to propagate.

User app commands (`/ping`, `/status`, `/link`, `/track`, `/album`, `/artist`) have
`integration_types: [0, 1]` and `contexts: [0, 1, 2]`, so they work in servers,
DMs with the bot user, and other DMs/group DMs when the app is installed to a
user's account. `/purge` is user-install only (`integration_types: [1]`) and
limited to DM/group-DM contexts (`contexts: [1, 2]`). Role management commands
(`/create-role`, `/manage-role`) are guild-install and guild-context only
(`integration_types: [0]`, `contexts: [0]`).

### Purge command (`/purge`)

`/purge` deletes the invoking user's own messages in the current DM or group DM
from the last 14 days. It defers immediately with an ephemeral response, then
fetches history in pages of 100 and deletes only messages authored by the
invoking user, with bounded concurrency (overlapping page fetches and deletes)
while Nostrum's rate limiter handles Discord's route buckets. Messages already
deleted (`404`/`10008`) are reported as already gone; other failures and
history-access errors are summarized in the final ephemeral edit. Bulk delete
is not used because Discord restricts it to guild channels with
`MANAGE_MESSAGES`.

To use the user app commands, install the app to your Discord account from the
app's Discord Provided Link (`https://discord.com/oauth2/authorize?client_id=<application-id>`)
by choosing **Add to my apps**, or use a direct user-install link:

```
https://discord.com/oauth2/authorize?client_id=<application-id>&scope=applications.commands&integration_type=1
```

### Music commands (`/link`, `/track`, `/album`, `/artist`)

Users link Spotify from **https://dash.acw.rest/connections** (the Solid
dashboard). The dashboard resolves the user's Discord identity from Better Auth
(`account` row with provider `discord`), verifies Discord server membership via
the bot API, and starts a bot-owned Spotify OAuth flow:

1. `POST /api/bot/users/:discord_id/links/spotify/start` (HMAC service auth)
   returns a Spotify authorize URL with a stateless signed `state` carrying the
   Discord user id + provider + expiry.
2. Spotify redirects to `https://discordbot.acw.rest/auth/spotify/callback`.
3. The bot verifies the state, exchanges the code, encrypts and stores the
   tokens in the shared `bot_accounts` row, and redirects the browser to
   `https://dash.acw.rest/connections?linked=spotify` (or `?error=...`).

Command responses (restyled in the acw voice: no embed color, bracketed mono
labels, Spotify attribution preserved):

- `/link` returns the dashboard connections URL immediately (no Spotify or
  database round-trip).
- `/track` posts a public embed with the track link, artists, album, and album
  art (`[track]` / `[episode]` labels). Podcast episodes are shareable too.
- `/album` and `/artist` post the current album / first artist (music tracks).
- `/track`, `/album`, and `/artist` are acknowledged with an immediate deferred
  response over HTTP interactions, then the original response is edited with
  the embed (ephemeral results replace the public deferral with a private
  follow-up). Slow Spotify lookups no longer risk Discord's 3-second timeout.
- Errors (not linked, nothing playing, local files/ads, expired link, Spotify
  unreachable) are ephemeral and point at `dash.acw.rest/connections`.

Spotify API behavior implemented:

- Uses only `GET /me` and `GET /me/player/currently-playing` from the Personal
  OpenAPI spec, with minimal scope `user-read-currently-playing`.
- Access tokens refresh before expiry (and once on `401`); an `invalid_grant`
  refresh failure deletes the stored tokens so the dashboard shows Connect
  again. `invalid_client` keeps tokens and reports an app-configuration error.
- `403` responses show the likely causes (allowlist / Premium / scope).
- `429` responses inspect `error.reason`: `QUOTA_EXCEEDED` stops and shows a
  temporary-unavailable message without retrying; normal rate limits honor
  `Retry-After` and retry within a small bounded budget and attempt cap.
- Successful currently-playing results are cached for 5 seconds per user
  (`spotify_playback_cache_seconds`) in local memory and mirrored to Upstash
  Redis so all Fly Machines share the warm cache. Linked-account rows are also
  cached in Redis with write-through invalidation (and a `fresh: true` read
  bypass for rotated refresh-token recovery), keeping the Postgres hot path off
  repeated commands.
- Embeds attribute Spotify metadata with the official Spotify icon
  (`priv/static/assets/spotify-icon.png`, from Spotify's Design Guidelines).

**Spotify Personal tier limits (as of 2026):** this integration targets the
Personal Web API tier. Check the app's tier in the Developer Dashboard; Personal
apps need the app owner to have Spotify Premium, are limited to one Client ID,
and allow only the app owner plus **5 users added on the app's User Management
page**. Authorizing succeeds even for other users, but every Web API call then
returns `403` — the bot surfaces that with the likely causes. For a wider
audience or commercial use, apply for the Business tier at
https://developer.spotify.com/business/apply and keep using the current tier
while pending.

### Bot API (called by the dashboard Worker)

All `/api/bot/users/*` requests are authenticated with `BOT_API_SECRET` using
the same HMAC envelope style as the Worker -> Medusa account requests:

```
x-acw-bot-timestamp: <unix seconds>
x-acw-bot-signature: hex(HMAC-SHA256(secret, "<timestamp>\n<METHOD>\n<path>\n<discord_id>\n<sha256(raw body)>"))
```

The body-hash leg is appended only when the request carries a body (the POST
`links/:provider/start` endpoint always does); body-less GETs sign the
four-part message. Implementations must hash the exact raw bytes the server
receives. Timestamps must be within 5 minutes; missing `BOT_API_SECRET` fails
closed with 503; invalid signatures return 401.

- `GET /api/bot/status` — public runtime status (same shape as `/health`).
- `GET /api/bot/users/:discord_id` — guild membership state
  (`member` / `not_member` / `not_configured` / `failed`), Discord profile
  (username, display name, avatar URL via `DiscordApi.get_user/1`), linked
  provider summaries (`spotify`, `github`; no tokens), and the current Spotify
  playback summary (`now_playing`, `playback_state`).
- `POST /api/bot/users/:discord_id/links/:provider/start` — returns
  `authorize_url` for a bot-owned OAuth flow with a signed state.
- `DELETE /api/bot/users/:discord_id/links/:provider` — unlinks a provider.

The dashboard Worker resolves the acting Discord user id from Better Auth's
linked `discord` account row and never trusts a browser-supplied Discord id.

### Status page (gated)

`GET /` on the Fly origin renders the acw-styled status page. It requires the
shared Better Auth session cookie (`Domain=.acw.rest`):

- `KingdombotWeb.Plugs.RequireBetterAuth` forwards the request cookie to
  `GET <ACCOUNTS_URL>/api/auth/get-session` and accepts only a response whose
  `session.mfaVerified` is `true`.
- Signed-out or non-MFA sessions redirect to
  `https://accounts.acw.rest/login?redirect=https://discordbot.acw.rest/`.
- If the accounts service is unreachable the page fails closed with 503.
- `/health` stays public for Fly.io health checks and uptime monitors.

### Role management (owner only)

Two guild-only global slash commands are registered for the server owner
(`DISCORD_OWNER_ID` — required in production, local dev defaults to `940285292944961537`):

- `/create-role` opens a modal with:
  - **Role name** (1-100 characters)
  - **Role color** (optional hex like `#5865F2` or a color name)
  - **Three permission pickers** with common presets at the top
    (`Member`, `Moderator`, `Administrator`) and every Discord guild
    permission. Discord limits a modal to 5 top-level components and a select
    to 25 options, so all 52 permissions are split across three selects.
- `/manage-role` opens a modal with a role selector, a username/user-ID input,
  and an optional "Remove instead" checkbox. Assigning a role adds it and
  records a sticky assignment; the bot re-adds the role whenever it is removed
  via `GUILD_MEMBER_UPDATE` or the member rejoins (`GUILD_MEMBER_ADD`), and
  reconciles persisted assignments on READY. Deleting a role clears its
  assignments. Checking "Remove instead" removes the role and stops enforcing
  it for that user.

Both commands are also guarded in code: non-owner invocations and modal
submissions receive an ephemeral denial. Commands are registered with
`default_member_permissions: "0"` so they are hidden from non-admins in the
client; the owner still sees them.

Discord command names cannot contain spaces, so the commands appear as
`/create-role` and `/manage-role`. Slash commands also require Discord's
**Server Members Intent** (privileged) so the gateway receives member
update/add events. In production, sticky assignments are stored in the Neon
Postgres `bot_sticky_roles` table shared by all Fly Machines.

### Observability (Better Stack)

Both halves export to the ACW REST Better Stack project (team `t659609`, OTLP
source `3015274`, apps `3015277`/`3015278`):

- **Fly/Phoenix (`kingdombot`)** — the Sentry Elixir SDK is kept only as Better
  Stack's Sentry-compatible error reporter (`BETTERSTACK_DSN`); its logger
  handler captures crashes and `Logger.error` events but structured Sentry logs
  are disabled. `Kingdombot.Telemetry.LoggerHandler` + `Exporter` send
  `info`+ logs and counters/histograms/gauges as OTLP/protobuf to the Better
  Stack `/v1/logs` and `/v1/metrics` endpoints. OpenTelemetry traces (Phoenix/Bandit
  requests plus custom spans around interactions, deferred modal submissions,
  Discord REST calls, sticky-role enforcement, and presence updates) export
  through `opentelemetry_exporter` to `/v1/traces`. `Kingdombot.Sentry` adds
  Discord user/tags/breadcrumbs (never message content or tokens), scrubs
  credentials in `before_send`, and links errors to the active OTel trace.
- **Cloudflare Worker (`kingdombot-edge`)** — `@sentry/cloudflare` `withSentry`
  is used only for error capture to Better Stack (`BETTERSTACK_DSN`) with
  redaction in `beforeSend`; Cloudflare Workers Observability destinations
  `betterstack-logs` / `betterstack-traces` export console logs and traces
  (including explicit signature/payload/forward spans) as OTLP. Custom counters
  and duration histograms go to the Better Stack OTLP source via
  `src/telemetry.ts`. W3C `traceparent` is propagated to the Fly origin's W3C
  trace context so one trace spans Worker → Phoenix → Better Stack.
  `dataCollection` disables request bodies, headers, cookies, query params, and
  inferred IP/user data.

The Worker release comes from the `CF_VERSION_METADATA` binding. CI passes
`BETTERSTACK_RELEASE=kingdombot@<git-sha>` to Fly deployments. Locally, leave
`BETTERSTACK_DSN` / `BETTERSTACK_OTEL_TOKEN` blank to disable sending; set them
(and `BETTERSTACK_OTEL_ENDPOINT`) in `.env`/`edge/.dev.vars` to exercise
Better Stack.

### Cloudflare Worker

```bash
cd edge
bun install
cp .dev.vars.example .dev.vars
# Fill in DISCORD_PUBLIC_KEY, ORIGIN_URL=http://localhost:4000,
# BETTERSTACK_DSN, BETTERSTACK_OTEL_ENDPOINT, and BETTERSTACK_OTEL_TOKEN
bun run dev
```

Wrangler serves the Worker on http://localhost:8787. Point Discord's
Interactions Endpoint URL at a public tunnel to `http://localhost:8787/interactions`
(or a deployed Worker) if you want to test real Discord interactions.

### Tests

```bash
mix test                 # Elixir: signature, interactions, bot API, OAuth callbacks, status gate, accounts, music
mix precommit            # compile --warnings-as-errors, unused deps, format check, tests
cd edge && bun run check # bun check typecheck + Vitest worker tests
```

Tests use process-local fakes for outbound HTTP (`Kingdombot.TestHTTP`),
Discord REST (`Kingdombot.TestDiscordApi`), Postgres (`Kingdombot.FakeDatabase`),
and Redis (`Kingdombot.TestRedis`), so they never open sockets or hit provider
APIs. Linked-account tests verify tokens are encrypted before storage.

## Environment variables

| Variable | Where | Required | Notes |
| --- | --- | --- | --- |
| `SECRET_KEY_BASE` | Fly secret | prod | `mix phx.gen.secret` |
| `DISCORD_TOKEN` | Fly secret / local env | prod | Bot token from Developer Portal → Bot |
| `DISCORD_PUBLIC_KEY` | Fly secret + Worker secret / local env | prod | General Information → Public Key |
| `DISCORD_GUILD_ID` | Fly secret / local env | prod | The one server for auto-replies, membership checks, sticky roles, and clearing legacy guild commands |
| `DISCORD_OWNER_ID` | Fly secret / local env | prod | User ID allowed to run role commands; production fails closed at boot when unset (server owner `940285292944961537`; local dev falls back to it) |
| `BOT_API_SECRET` | Fly secret + Worker secret | prod | Shared HMAC secret for Worker → `/api/bot/users/*`; missing = 503 |
| `DATABASE_URL` | Fly secret / local env | prod | Neon Postgres connection string for the `kingdombot` database (`priv/sql/001_bot_state.sql` + `priv/sql/002_bot_quarantine.sql` + `priv/sql/003_bot_member_verifications.sql`) |
| `DISCORD_KICK_UNVERIFIED_GRACE_HOURS` | Fly env / local env | no | Hours a new member has to verify before being kicked (default `24`; `0` kicks on the next sweep) |
| `DISCORD_VERIFY_EXEMPT_ROLE_ID` | Fly env / local env | no | Optional role ID whose holders are never kicked by the verification sweep (owner, administrators, and bots are already exempt) |
| `UPSTASH_REDIS_REST_URL` | Fly secret / local env | prod | Upstash Redis REST URL for the gateway leader lease, shared gateway status, and shared playback/account caches |
| `UPSTASH_REDIS_REST_TOKEN` | Fly secret / local env | prod | Upstash Redis REST token (write access) |
| `STICKY_ROLES_FILE` | local env | no | Local-dev fallback JSON file for sticky roles when `DATABASE_URL` is unset |
| `QUARANTINE_ROLE_ID` | `fly.toml` env / local env | prod | Bot-managed zero-permission quarantine role ID used by `/quarantine`; the bot locks its channel overwrites across the whole guild |
| `QUARANTINE_FILE` | local env | no | Local-dev fallback JSON file for active quarantines when `DATABASE_URL` is unset |
| `ACCOUNTS_FILE` | local env | no | Local-dev fallback JSON file for linked accounts when `DATABASE_URL` is unset |
| `DASHBOARD_URL` | Fly env / local env | no | Dashboard base URL for links and OAuth returns; default `https://dash.acw.rest` in prod, `http://localhost:3000/dash` in dev |
| `ACCOUNTS_URL` | Fly env / local env | no | Accounts origin used to validate the shared Better Auth session; default `https://accounts.acw.rest` in prod, `http://localhost:3000` in dev |
| `STATUS_URL` | Fly env / local env | no | Public bot origin for static assets/redirects; default `https://discordbot.acw.rest/` in prod, `http://127.0.0.1:4000/` in dev |
| `OAUTH_CALLBACK_BASE_URL` | Fly env / local env | no | Base URL for `/auth/:provider/callback` redirect URIs; default `https://discordbot.acw.rest` in prod, `http://127.0.0.1:4000` in dev |
| `SPOTIFY_PLAYBACK_CACHE_SECONDS` | Fly env / local env | no | Currently-playing cache TTL in seconds shared through Redis and local memory (default `5`; `0` disables) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Fly secret / local env | no | Discord OAuth client for bot-owned flows (`CLIENT_ID` / `CLIENT_SECRET` accepted as local fallbacks) |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | Fly secret / local env | `/track` | Spotify Developer Dashboard app credentials |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Fly secret / local env | no | GitHub OAuth App credentials for dashboard linking |
| `DISCORD_TRIGGER_CHANNEL_ID` | Fly env/secret / local env | no | Optional single channel ID for auto-replies (omit to allow all guild channels) |
| `DISCORD_TRIGGER_CHANNEL_IDS` | Fly env/secret / local env | no | Optional comma-separated channel IDs (alternative to `DISCORD_TRIGGER_CHANNEL_ID`) |
| `PHX_HOST` | `fly.toml` env | yes | Public bot hostname, `discordbot.acw.rest` |
| `PORT` | `fly.toml` env | yes | Internal port (`8080` on Fly) |
| `ORIGIN_URL` | `edge/wrangler.jsonc` var / `.dev.vars` | yes | Fly app origin URL (no trailing slash) |
| `BETTERSTACK_DSN` | Fly secret + Worker secret / local env | prod | Better Stack Error tracking DSN (`3015277` for Fly, `3015278` for Worker); blank disables error reporting |
| `BETTERSTACK_ENVIRONMENT` | `fly.toml` env / `edge/wrangler.jsonc` var / local env | no | Defaults to `production` in prod, `development`/`test` elsewhere |
| `BETTERSTACK_RELEASE` | deploy workflow / optional local env | no | Fly: CI sets `kingdombot@<git-sha>`; Worker release uses `CF_VERSION_METADATA` |
| `BETTERSTACK_TRACES_SAMPLE_RATE` | `fly.toml` env / local env | no | Float `0.0`–`1.0`; defaults to `0.2` in production, `1.0` in other environments (Fly OTel traces) |
| `BETTERSTACK_OTEL_ENDPOINT` | Fly env / `edge/wrangler.jsonc` var / local env | prod | Better Stack OTLP source endpoint (no `/v1` suffix); logs/metrics/traces skipped when blank |
| `BETTERSTACK_OTEL_TOKEN` | Fly secret + Worker secret / local env | prod | Better Stack OTLP source token for `/v1/traces`, `/v1/logs`, `/v1/metrics` |

Local `.env` is gitignored; `edge/.dev.vars` is gitignored.

### Discord developer portal setup

1. Create/select the application, copy the **Public Key** and **Bot Token**.
2. Under **Bot**, enable **Message Content Intent** (required for automatic
   responses) and **Server Members Intent** (required for sticky role
   enforcement on member updates/rejoins). The gateway intents in
   `config/runtime.exs` are
   `[:guilds, :guild_members, :guild_messages, :guild_moderation, :message_content]`.
   `:guild_moderation` (non-privileged) is required for Auto Moderation rule
   and action-execution gateway events.
3. Under **OAuth2**, copy the **Client ID** and **Client Secret**. Add redirect
   URLs:
   - `https://accounts.acw.rest/api/auth/callback/discord` (Better Auth
     "Connect Discord" account linking on the Worker)
   - `https://discordbot.acw.rest/auth/discord/callback` (bot-owned Discord
     OAuth, if used)
   - `https://discordbot.acw.rest/auth/spotify/callback` (Spotify app)
   - `https://discordbot.acw.rest/auth/github/callback` (GitHub OAuth App)
4. Copy the server (guild) ID with Developer Mode enabled.
5. Under **Installation**, enable both **User Install** and **Guild Install**
   and keep the **Install Link** as **Discord Provided Link**. Set default
   scopes to `applications.commands` for User Install and
   `applications.commands` + `bot` for Guild Install.
6. After deploying the Worker, set **Interactions Endpoint URL** to
   `https://discordbot.acw.rest/interactions`. Discord will send a `PING`; the
   Worker answers it directly.

## Deployment

### 1. Fly.io

Create a Neon Postgres database (e.g. `kingdombot`) and apply the schema:

```bash
psql "$DATABASE_URL" -f priv/sql/001_bot_state.sql
psql "$DATABASE_URL" -f priv/sql/002_bot_quarantine.sql
```

Create an Upstash Redis database (same region as the Fly app) and use its REST
URL/token. Then create the app/secrets if needed:

```bash
fly apps create <your-app-name>   # if it does not exist yet
fly secrets set \
  SECRET_KEY_BASE="$(mix phx.gen.secret)" \
  DISCORD_TOKEN="..." \
  DISCORD_PUBLIC_KEY="..." \
  DISCORD_GUILD_ID="..." \
  DISCORD_OWNER_ID="..." \
  BOT_API_SECRET="..." \
  DISCORD_CLIENT_ID="..." \
  DISCORD_CLIENT_SECRET="..." \
  SPOTIFY_CLIENT_ID="..." \
  SPOTIFY_CLIENT_SECRET="..." \
  GITHUB_CLIENT_ID="..." \
  GITHUB_CLIENT_SECRET="..." \
  DATABASE_URL="postgresql://..." \
  UPSTASH_REDIS_REST_URL="https://..." \
  UPSTASH_REDIS_REST_TOKEN="..." \
  BETTERSTACK_DSN="https://<app-token>@<host>/3015277" \
  BETTERSTACK_OTEL_TOKEN="<source-token>"
```

Scale the app to 3 Machines in the primary region, then deploy from the
repository root:

```bash
fly scale count 3 --region iad --yes
just deploy
```

`just deploy` runs `fly deploy --remote-only --strategy rolling
--max-unavailable 1 --yes` with `BETTERSTACK_RELEASE=kingdombot@<git-sha>`.
`fly.toml` sets `auto_stop_machines = "off"`, `auto_start_machines = false`,
and `min_machines_running = 3`. A rolling deploy replaces one Machine at a
time, so the remaining Machines keep serving HTTP interactions; the Upstash
Redis lease hands the single Discord gateway connection from the old leader to
a survivor/new leader. Linked accounts and sticky roles persist in Neon
Postgres; no Fly volume is used.

### 2. Cloudflare Worker

```bash
cd edge
bun install --frozen-lockfile
bunx wrangler login
bunx wrangler secret put DISCORD_PUBLIC_KEY
bunx wrangler secret put BETTERSTACK_DSN
bunx wrangler secret put BETTERSTACK_OTEL_TOKEN
bun run deploy
```

Wrangler deploys the Worker and attaches the custom domain configured in
`edge/wrangler.jsonc` (`discordbot.acw.rest`). Discord's Interactions Endpoint
URL is `https://discordbot.acw.rest/interactions`; the gated status page is
`https://discordbot.acw.rest/`. The old `dash.bot.acw.rest` dashboard host is
retired: it is a Worker custom domain on the `acwrest` Worker (for TLS) plus a
zone dynamic redirect rule, and 308-redirects to `https://dash.acw.rest` (the
merged dashboard served by the Solid app's Worker).

**Zone firewall note:** the `acw.rest` zone has an `acw.rest custom firewall`
ruleset (`http_request_firewall_custom`) that blocks cloud-hosted IP ranges.
Discord's servers run on cloud infrastructure, so that rule excludes
`http.host eq "discordbot.acw.rest"`. Keep an exemption for `discordbot.acw.rest`
(and for `accounts.acw.rest` / `dash.acw.rest` on the site Worker) — without it
Discord's endpoint validation/interactions and Fly → accounts session checks
fail before reaching the Worker. The zone's `acw.rest origin lock` header
rewrite is harmless to Kingdombot because the Fly app does not require that
header.

### GitHub Actions

The workflows live at the repository root:

- `.github/workflows/bot-ci.yml` runs Elixir checks/tests (in `bot/`) and
  Worker typecheck/tests (in `bot/edge/`) on pushes and pull requests that touch
  `bot/**`.
- `.github/workflows/bot-deploy.yml` deploys both targets on pushes to `main`
  touching `bot/**` (and manual dispatch). Configure repository secrets:
  - `FLY_API_TOKEN`
  - `CLOUDFLARE_API_TOKEN`
  - `CLOUDFLARE_ACCOUNT_ID`

Worker secrets are set once with `wrangler secret put` (not synced by CI).

## Vendored Discord client

Nostrum is vendored in `vendor/nostrum/` and wired as a path dependency in
`mix.exs` (`{:nostrum, path: "vendor/nostrum", runtime: false}`), not fetched
from Hex. Its license and upstream README are kept alongside the source; its
dev/test-only Hex dependencies were trimmed from the vendored `mix.exs`. Extend
the client directly under `vendor/nostrum/lib/` instead of patching around it
in `lib/kingdombot/`. Current extensions cover the full Auto Moderation API
(audit-log reasons, all trigger metadata fields, custom block messages,
TIMEOUT and BLOCK_MEMBER_INTERACTION/quarantine actions, gateway
`AUTO_MODERATION_ACTION_EXECUTION`), member timeouts, bulk bans, member search,
guild permission queries, member AutoMod quarantine flags, and normalized
channel permission overwrite payloads. Keep `mix format` clean (the formatter
covers `vendor/`) and add tests for client extensions alongside the existing
bot tests. The Fly Dockerfile copies `vendor/` before `mix deps.get` because
the path dependency must exist when dependencies are resolved.

## Moderation, Auto Moderation, and quarantine

- **Auto Moderation** (`Kingdombot.Discord.AutoModeration`) manages rules through
  the vendored client and ships recommended rule presets (spam, mention spam,
  profanity/slurs, invite links, optional member-profile quarantine) via
  `/automod apply`. Gateway rule create/update/delete and action-execution
  events are logged; `handle_action_execution(..., quarantine: true)` can also
  apply Kingdombot's own quarantine role.
- **Quarantine** (`Kingdombot.Discord.Quarantine`) uses the bot-managed
  zero-permission quarantine role configured by `QUARANTINE_ROLE_ID` (falling
  back to find/create `Quarantined` only when unset). It saves a member's
  roles, replaces them with that role, denies view/message/voice/thread
  permissions for the role in every guild channel (and re-locks new channels
  on `CHANNEL_CREATE`), optionally applies a timeout, and persists the record
  in `bot_quarantines` (`QuarantineStore`). READY/reconcile also repairs the
  configured role's permissions and channel locks. Member updates/joins
  re-apply the quarantine role; release restores still-existing roles and
  clears the timeout. Quarantined members are skipped by sticky-role
  enforcement so the two systems cannot fight.
- **Subscriber verification / unverified kicks** (`Kingdombot.Discord.Verification`,
  `VerificationStore`): the website's Linked Roles (`verify.acw.rest`, metadata
  `verified` + `tier`) let Discord grant the Verified and Base/Pro/Max roles
  automatically; the bot handles the one thing Linked Roles cannot — kicking
  people who join and never verify. `GUILD_MEMBER_ADD` records a pending row
  (reset on rejoin); gaining the Verified role marks the row verified so a
  later subscription lapse never kicks (Discord removes the role instead);
  READY backfills existing unverified members with the grace clock starting at
  rollout; a minute timer sweeps due rows, DMs a short notice (best effort),
  kicks, and clears the row. The Verified role ID, Base/Pro/Max role IDs, the
  Verify category/channel IDs, and the Verified/tier Linked Role rules are
  hard-coded in `Kingdombot.Discord.ServerLayout` (not env-tunable); the Verify
  channel embed is ensured by `VerifyChannel.ensure_embed/1` on READY. Default
  grace is 24h (`DISCORD_KICK_UNVERIFIED_GRACE_HOURS`), optional exempt role
  via `DISCORD_VERIFY_EXEMPT_ROLE_ID`, and owner/administrators/bots are never
  kicked. State lives in `bot_member_verifications` (Postgres in production,
  memory/JSON locally) so all Machines share the grace clock.
- **Commands**: `/quarantine` (`user`, optional `duration_minutes`, `reason`),
  `/unquarantine` (`user`, `reason`), `/timeout` (`user`,
  `duration_minutes`, `reason`), and `/automod` (`action`: list/apply/enable/
  disable/delete, optional `rule_id`, optional `alert_channel`). They are
  guild-only with Discord default permissions (`MODERATE_MEMBERS` for member
  moderation, `MANAGE_GUILD` for automod) and are re-checked against the
  interaction member permissions/owner. The bot needs `MODERATE_MEMBERS`,
  `MANAGE_ROLES`, `MANAGE_CHANNELS`, and `MANAGE_GUILD` for the full feature set.

## Adding features

- **New auto-response**: add an entry to `priv/discord/responses.json`:

  ```json
  "your phrase": ["First response", "Second response"]
  ```

- **New slash command**: add its definition to `Kingdombot.Discord.Commands.definitions/0`
  and a matching `handle/2` clause in the same module. It will be registered on
  the next gateway READY.
- **New gateway event**: add a `handle_event/1` clause to
  `Kingdombot.Discord.Consumer`. Events are dispatched in parallel tasks by
  Nostrum; add intents to `gateway_intents` in `config/runtime.exs` if needed.
- **New bot API endpoint**: add a route in `KingdombotWeb.Router` under
  `/api/bot` with the `:bot_api` pipeline, implement it in
  `KingdombotWeb.Api.BotController`, and call it from the dashboard through
  `src/server/bot.ts` (`botApi`) on the Worker side.
- **Linked-account provider**: implement `Kingdombot.Accounts.Provider`
  (`configured?/0`, `authorize_url/1`, `connect/1`) in
  `lib/kingdombot/accounts/`, register it in `Kingdombot.Accounts.Providers`,
  and add its token keys to `Kingdombot.Accounts` (encrypted at rest). The
  dashboard Connections page and the stateless OAuth callback are generic.
- **Persistence**: production stores linked accounts (`bot_accounts`), sticky
  roles (`bot_sticky_roles`), active quarantines (`bot_quarantines`), and
  member verification state (`bot_member_verifications`) in Neon Postgres and
  coordinates the single Discord gateway connection plus shared status in
  Upstash Redis. Local dev/tests still support in-memory or JSON-file stores
  when `DATABASE_URL` is unset.
