import { bindings, defineConfig, triggers } from "cf/config";

// Cloudflare Worker configuration for acw.rest.
// `cf` (1.0+) loads this file; the Cloudflare Vite plugin adopts the `ssr`
// environment from @solidjs/vite-plugin and builds the Worker entry
// `src/worker.ts` (the virtual:solid-ssr-handler plus scheduled auth upkeep)
// together with the static client assets.
export default defineConfig({
  worker: {
    name: "acwrest",
    entrypoint: "src/worker.ts",
    compatibilityDate: "2026-12-16",
    domains: [
      "acw.rest",
      "www.acw.rest",
      "accounts.acw.rest",
      "dash.acw.rest",
      "verify.acw.rest",
      "dash.bot.acw.rest",
    ],
    // Every 5 minutes: remove unverified accounts older than 24h and send
    // any pending MFA/passkey requirement emails. Every minute: poll Resend's
    // Receiving API for owner replies to support tickets. Every 15 minutes:
    // reconcile Discord Linked Roles metadata against current subscriptions.
    triggers: [
      triggers.scheduled({ schedule: "*/5 * * * *" }),
      triggers.scheduled({ schedule: "* * * * *" }),
      triggers.scheduled({ schedule: "*/15 * * * *" }),
    ],
    workersDev: false,
    // Cloudflare's native Workers observability exports console logs and
    // request/custom spans as OTLP to the account-level Better Stack
    // destinations; metrics are exported by src/server/telemetry.ts.
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        destinations: ["betterstack-logs"],
        persist: false,
      },
      traces: {
        enabled: true,
        destinations: ["betterstack-traces"],
        persist: false,
      },
    },
    // Every server variable read by env.ts must be a binding on the Worker.
    // Mark them all as secrets so values are supplied at deploy time (or from
    // .env / .dev.vars during local development) rather than committed here.
    env: {
      SESSION_SECRET: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
      BETTER_AUTH_API_KEY: bindings.secret(),
      BETTER_AUTH_ADMIN_USER_IDS: bindings.secret(),
      DEVICE_AUTH_CLIENT_IDS: bindings.secret(),
      DATABASE_URL: bindings.secret(),
      LOGS_DATABASE_URL: bindings.secret(),
      TURNSTILE_SECRET: bindings.secret(),
      TURNSTILE_HOSTNAMES: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
      RESEND_RECEIVING_API_KEY: bindings.secret(),
      EMAIL_FROM: bindings.secret(),
      SUPPORT_INBOX_EMAIL: bindings.secret(),
      SUPPORT_REPLY_DOMAIN: bindings.secret(),
      // RESEND_WEBHOOK_SECRET is deliberately not bound yet: the Resend
      // plan's webhook limit is full, so support replies are polled. Add
      // this binding when the webhook is enabled — env.ts already accepts
      // the variable.
      MEDUSA_BACKEND_URL: bindings.secret(),
      MEDUSA_PUBLISHABLE_KEY: bindings.secret(),
      MEDUSA_CUSTOMER_SECRET: bindings.secret(),
      ACCOUNT_API_SECRET: bindings.secret(),
      CF_ACCESS_CLIENT_ID: bindings.secret(),
      CF_ACCESS_CLIENT_SECRET: bindings.secret(),
      DISCORD_CLIENT_ID: bindings.secret(),
      DISCORD_CLIENT_SECRET: bindings.secret(),
      DISCORD_ROLE_TOKEN_KEY: bindings.secret(),
      BOT_API_URL: bindings.secret(),
      BOT_API_SECRET: bindings.secret(),
      BETTERSTACK_DSN: bindings.secret(),
      BETTERSTACK_ENVIRONMENT: bindings.secret(),
      BETTERSTACK_OTEL_ENDPOINT: bindings.secret(),
      BETTERSTACK_OTEL_TOKEN: bindings.secret(),
      BETTERSTACK_HEARTBEAT_AUTH_MAINTENANCE_URL: bindings.secret(),
      BETTERSTACK_HEARTBEAT_SUPPORT_EMAIL_POLL_URL: bindings.secret(),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
});
