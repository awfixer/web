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
    // Neon Postgres connection string for Better Auth storage.
    DATABASE_URL: v.pipe(v.string(), v.minLength(1)),
    // Turnstile bot protection (server-side siteverify secret).
    TURNSTILE_SECRET: v.pipe(v.string(), v.minLength(1)),
    // Comma-separated hostnames accepted in Turnstile siteverify responses.
    // Local dev may include localhost/127.0.0.1; production must not.
    TURNSTILE_HOSTNAMES: v.pipe(v.string(), v.minLength(1)),
    // Resend transactional email key.
    RESEND_API_KEY: v.pipe(v.string(), v.minLength(1)),
    // Verified Resend sender address.
    EMAIL_FROM: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "acw <noreply@acw.rest>",
    ),
    // Medusa v2 commerce backend (Store API). Optional so builds and the rest
    // of the site work before the shop backend is deployed; the shop shows a
    // friendly setup state when absent.
    MEDUSA_BACKEND_URL: v.optional(v.pipe(v.string(), v.minLength(1))),
    MEDUSA_PUBLISHABLE_KEY: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Stable secret used to derive auto-created Medusa customer credentials
    // for Better Auth accounts (users never need a second account).
    MEDUSA_CUSTOMER_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Cloudflare Access service token used by the Worker to reach the
    // Access-protected Medusa backend at a.acw.rest (production only).
    CF_ACCESS_CLIENT_ID: v.optional(v.pipe(v.string(), v.minLength(1))),
    CF_ACCESS_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.minLength(1))),
    // Sentry DSN for the Cloudflare Worker (server-side errors + traces).
    SENTRY_DSN: v.optional(v.pipe(v.string(), v.minLength(1))),
  },
  client: {
    VITE_APP_NAME: v.optional(v.pipe(v.string(), v.minLength(1)), "acw"),
    VITE_TURNSTILE_SITE_KEY: v.pipe(v.string(), v.minLength(1)),
    // Sentry DSN for the browser SDK (public; baked at build time).
    VITE_SENTRY_DSN: v.optional(v.pipe(v.string(), v.minLength(1))),
  },
};
