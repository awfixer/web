import * as v from "valibot";

// The typed env schema (probed by the plugin from the project root): plain
// objects of Standard Schema validators — valibot here, but zod, arktype, or
// any compliant library works, even mixed per key.
//
// `server` vars come through `virtual:solid-env/server` (server modules only;
// importing it from client code fails the build) and are read from
// process.env at BOOT, validated then: secrets rotate without a rebuild and
// never appear in build artifacts. `client` vars must carry the public
// VITE_ prefix and come through `virtual:solid-env/client` as validated values
// baked into the bundle. Generated types land in solid-env.d.ts.
export default {
  server: {
    // Comma-separated, newest first — see src/server/session.ts for the
    // rotation story. Generate one: `openssl rand -base64 32`.
    SESSION_SECRET: v.pipe(v.string(), v.minLength(32)),
    // Better Auth's signing/encryption secret (independent of the app session
    // cookie). Generate one: `openssl rand -base64 32`.
    BETTER_AUTH_SECRET: v.pipe(v.string(), v.minLength(32)),
    // Public origin of this app, used for auth callbacks and redirects.
    BETTER_AUTH_URL: v.pipe(v.string(), v.minLength(1)),
    // API key for Better Auth Infrastructure (dash plugin).
    BETTER_AUTH_API_KEY: v.pipe(v.string(), v.minLength(1)),
    // Optional comma-separated Better Auth user ids that always have admin
    // access (bootstrap). Roles in the user table also grant admin access.
    BETTER_AUTH_ADMIN_USER_IDS: v.optional(v.pipe(v.string())),
    // Comma-separated client ids allowed to start the device authorization
    // flow (RFC 8628). Defaults to the CLI/MCP clients.
    DEVICE_AUTH_CLIENT_IDS: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "acw-cli,acw-mcp",
    ),
    // Neon Postgres connection string for Better Auth storage.
    DATABASE_URL: v.pipe(v.string(), v.minLength(1)),
    // Neon connection string for the central raw `logs` database (`app_logs`).
    // Optional so local builds work before logging is configured.
    LOGS_DATABASE_URL: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Turnstile bot protection (server-side siteverify secret).
    TURNSTILE_SECRET: v.pipe(v.string(), v.minLength(1)),
    // Comma-separated hostnames accepted in Turnstile siteverify responses.
    // Local dev may include localhost/127.0.0.1; production must not.
    TURNSTILE_HOSTNAMES: v.pipe(v.string(), v.minLength(1)),
    // Resend transactional email key (sending access is enough for outbound).
    RESEND_API_KEY: v.pipe(v.string(), v.minLength(1)),
    // Full-access Resend key used by the support inbox poller/webhook to read
    // received messages. Optional so local builds work without inbound email.
    RESEND_RECEIVING_API_KEY: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Verified Resend sender address.
    EMAIL_FROM: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "acw <noreply@acw.rest>",
    ),
    // Comma-separated owner inbox(es) that receive support tickets and whose
    // replies are accepted by the inbound email webhook.
    SUPPORT_INBOX_EMAIL: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "a@acw.rest",
    ),
    // Resend-managed receiving domain for ticket+<token> Reply-To addresses.
    SUPPORT_REPLY_DOMAIN: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "ringole.resend.app",
    ),
    // Signing secret for the Resend email.received webhook (Svix). Optional so
    // local builds work without inbound email; the webhook returns 503 until set.
    RESEND_WEBHOOK_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Medusa v2 commerce backend (Store API). Optional so builds and the rest
    // of the site work before the shop backend is deployed; the shop shows a
    // friendly setup state when absent.
    MEDUSA_BACKEND_URL: v.optional(v.pipe(v.string(), v.minLength(1))),
    MEDUSA_PUBLISHABLE_KEY: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Stable secret used to derive auto-created Medusa customer credentials
    // for Better Auth accounts (users never need a second account).
    MEDUSA_CUSTOMER_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Shared HMAC secret for signed Worker -> Medusa account read requests.
    // Optional with the rest of the Medusa config so builds work without a
    // backend; account panels show a setup state when absent.
    ACCOUNT_API_SECRET: v.optional(v.pipe(v.string(), v.minLength(32))),
    // Cloudflare Access service token used by the Worker to reach the
    // Access-protected Medusa backend at a.acw.rest (production only).
    CF_ACCESS_CLIENT_ID: v.optional(v.pipe(v.string(), v.minLength(1))),
    CF_ACCESS_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Discord OAuth application (the same application as the bot) used for
    // "Connect Discord" account linking via Better Auth's Discord provider.
    // Optional so builds work without Discord linking configured.
    DISCORD_CLIENT_ID: v.optional(v.pipe(v.string(), v.minLength(1))),
    DISCORD_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // AES-256-GCM key material for the Discord Linked Roles user OAuth tokens
    // stored in discord_role_connections. Generate with:
    //   openssl rand -base64 32
    DISCORD_ROLE_TOKEN_KEY: v.optional(v.pipe(v.string(), v.minLength(32))),
    // Elixir bot API origin (Fly.io) and the shared HMAC secret used by the
    // dashboard Worker to call /api/bot/* (status, linked accounts, OAuth
    // start/unlink). Optional so the site builds without the bot API.
    BOT_API_URL: v.optional(v.pipe(v.string(), v.minLength(1))),
    BOT_API_SECRET: v.optional(v.pipe(v.string(), v.minLength(32))),
    // Better Stack Error tracking application DSN (Sentry-compatible SDK) for
    // the Cloudflare Worker. Traces/logs use Cloudflare Workers OTLP export and
    // metrics use the Better Stack OTLP source endpoint/token below.
    BETTERSTACK_DSN: v.optional(v.pipe(v.string(), v.minLength(1))),
    BETTERSTACK_ENVIRONMENT: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Better Stack OpenTelemetry source endpoint (no /v1 suffix) and token for
    // Worker metric export.
    BETTERSTACK_OTEL_ENDPOINT: v.optional(v.pipe(v.string(), v.minLength(1))),
    BETTERSTACK_OTEL_TOKEN: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Better Stack heartbeat URLs pinged after each successful scheduled job.
    BETTERSTACK_HEARTBEAT_AUTH_MAINTENANCE_URL: v.optional(
      v.pipe(v.string(), v.minLength(1)),
    ),
    BETTERSTACK_HEARTBEAT_SUPPORT_EMAIL_POLL_URL: v.optional(
      v.pipe(v.string(), v.minLength(1)),
    ),
  },
  client: {
    VITE_TURNSTILE_SITE_KEY: v.pipe(v.string(), v.minLength(1)),
    // Stripe publishable key for saved-card setup in the account dashboard.
    // Optional so builds work without Stripe; the payment panel shows a setup
    // notice until it is present.
    VITE_STRIPE_PUBLISHABLE_KEY: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Better Stack browser JavaScript tag token (public; baked at build time).
    VITE_BETTERSTACK_JS_TAG_TOKEN: v.optional(
      v.pipe(v.string(), v.minLength(1)),
    ),
  },
};
