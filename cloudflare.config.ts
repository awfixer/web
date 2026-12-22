import { bindings, defineConfig } from "cf/config";

// Cloudflare Worker configuration for acw.rest.
// `cf` (1.0+) loads this file; the Cloudflare Vite plugin adopts the `ssr`
// environment from @solidjs/vite-plugin and builds the Worker entry generated
// at `virtual:solid-ssr-handler` together with the static client assets.
export default defineConfig({
  worker: {
    name: "acwrest",
    entrypoint: "virtual:solid-ssr-handler",
    compatibilityDate: "2026-12-16",
    domains: ["acw.rest", "www.acw.rest"],
    workersDev: false,
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true },
    },
    // Every server variable read by env.ts must be a binding on the Worker.
    // Mark them all as secrets so values are supplied at deploy time (or from
    // .env / .dev.vars during local development) rather than committed here.
    env: {
      SESSION_SECRET: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
      BETTER_AUTH_API_KEY: bindings.secret(),
      DATABASE_URL: bindings.secret(),
      TURNSTILE_SECRET: bindings.secret(),
      TURNSTILE_HOSTNAMES: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
      EMAIL_FROM: bindings.secret(),
      MEDUSA_BACKEND_URL: bindings.secret(),
      MEDUSA_PUBLISHABLE_KEY: bindings.secret(),
      MEDUSA_CUSTOMER_SECRET: bindings.secret(),
      CF_ACCESS_CLIENT_ID: bindings.secret(),
      CF_ACCESS_CLIENT_SECRET: bindings.secret(),
      SENTRY_DSN: bindings.secret(),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
});
