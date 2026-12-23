# Boundaries guide (for agents)

A boundary is any seam where one service, process, or trust domain hands data
to another. This repo is mostly seams: a Worker storefront, a Medusa backend,
an Elixir bot, a bot edge Worker, Sanity, Stripe, Resend, Neon, and Cloudflare
itself. Almost every production incident class this project can have — auth
bypass, silent data loss, replay, 500 cascades, budget regressions — is a
boundary failure, not an algorithm failure. "Optimizing a boundary" means
making the seam correct, reliable, and fast — in that order.

## Boundary inventory

Every boundary has: the contract mechanism, the files on both sides, and (when
it exists) the pinning test. When you touch one of these, update the pinning
tests on **both** sides in the same commit, or add them if missing.

| Boundary | Contract | Producer | Consumer | Pinning tests |
| --- | --- | --- | --- | --- |
| Worker → bot API | HMAC envelope `ts\nmethod\npath\ndiscordId[+\nsha256(body)]`, 5 min window | `src/server/bot.ts` (`botApi`) | `bot/lib/kingdombot_web/plugs/bot_service_auth.ex` + `Kingdombot.BotApi.verify_request/6` | `src/server/bot.test.ts` + `bot/test/.../api/bot_controller_test.exs` |
| Worker → Medusa account API | HMAC envelope `ts\nPOST\npath\naccountId\nemail\nsha256(body)`, 120 s skew, `preserveRawBody` | `src/lib/medusa.ts` (`requestAccountResource`) | `medusa/src/api/store/account/middlewares.ts` (`verifyAccountSignature`) | `src/server/account-envelope.test.ts` (Worker side; Medusa side covered by the same canonical string) |
| Worker → Medusa store API | Publishable key + Access service token + 10 s timeout | `src/lib/medusa.ts` (`createSdk`, store loaders) | Medusa Store API, `configureStoreSearch` | mapper/loader tests as shapes stabilize |
| Better Auth ↔ Medusa identity | HMAC-derived customer credentials, `ensureAccountCustomer` (in-flight map) | `src/lib/medusa.ts` | `medusa` customer login | **gap — no seam test** |
| Better Auth ↔ Neon | drizzle/neon-http schema; migrations must be applied | `src/lib/auth.ts`, `src/lib/auth-db.ts` | `scripts/*.sql` migrations | test-only auth instance (`src/server/auth-test-utils.test.ts`) |
| Worker ↔ Sanity | GROQ projections (`CONTENT_BODY_PROJECTION`, `src/lib/queries.ts`) + defensive mappers | `src/server/sanity.ts` | Sanity Content Lake | `src/server/sanity.test.ts`, `noise.test.ts`, `pages.test.ts` |
| Worker → Resend (outbound) | `EMAIL_FROM`, awaited sends in auth callbacks | `src/lib/email.ts` | Resend API | template/parse tests where shaped |
| Resend → Worker (inbound) | Svix signature (`RESEND_WEBHOOK_SECRET`) + owner-filtered polling | `src/api/webhooks/resend`, `src/server/support-inbound.ts` | Resend receiving | `src/lib/support-email.test.ts`; **gap — webhook signature untested** |
| Medusa ↔ Stripe | SetupIntents (`card`/`cashapp`), account holders, webhook `/hooks/payment/stripe_stripe` | `medusa/src/lib/account-payments.ts` | Stripe API | **gap — no unit tests in medusa yet** |
| Medusa ↔ Resend | notification idempotency keys (`store-credit-notice/<tx>`, `<type>/<id>`) | `medusa/src/jobs/*`, `medusa/src/workflows/*` | notification module dedupe | **gap** |
| Config | valibot schema (Standard Schema), server vars read at boot, `VITE_` vars baked | `env.ts` | every module via `virtual:solid-env/*` | build-time validation; extend per new var |
| Host gate | public allowlist, cross-host redirects, safe redirect targets | `src/lib/hosts.ts` | `src/middleware.ts`, every route guard | `src/lib/hosts.test.ts` |
| Bot edge ↔ Discord | Ed25519 interaction signature, fail-closed 503/401 | `bot/edge/src/*` | Discord API | `bot/edge` vitest suite |
| Cron → heartbeats | ping after each successful scheduled job | `src/server/heartbeat.ts` | Better Stack heartbeats | `src/server/heartbeat.test.ts` |

Secrets never cross a boundary in URLs, logs, or error messages — HMAC
envelopes carry *proof*, never the secret itself.

## The workflow for touching a boundary

1. **Find both ends.** Grep for the header name (`x-acw-bot-signature`,
   `x-acw-account-timestamp`, idempotency key) — the producer and consumer
   always name each other in comments.
2. **Find the pinning test.** If it exists, run it first and watch it pass. If
   it does not exist, write it first — and if the contract is currently
   broken, the test fails immediately, which is the cheapest possible
   discovery.
3. **Write the contract test with an independent implementation**
   (`node:crypto` / `:crypto` directly, never the production helper). Assert
   the canonical string, headers, exact body bytes, and the failure modes:
   unconfigured → fail closed, stale timestamp, tampered body, error mapping.
4. **Change both ends in one commit.** A one-sided change is how envelopes
   rot. If one side lives in `bot/` or `medusa/`, run their suites too
   (`cd bot && mix precommit`, `medusa` documented checks).
5. **Note the deploy coupling.** Some pairs must deploy together (Worker ↔
   Medusa account envelope; Worker ↔ bot envelope). Say so in the commit, in
   `AGENTS.md`, and order the deploys so the receiver tolerates both formats
   during the window, or ship the receiver first.
6. **Update the docs.** The inventory above, `AGENTS.md`, and any
   `.env.example`/template lines for new secrets.

### Worked example: the bot body-hash envelope

The Worker's `botApi` signs POSTs with a body as
`ts\nmethod\npath\ndiscordId\n<sha256(body)>`, and the Elixir plug documented
that it hashes `conn.assigns[:raw_body]`, "stashed by Parsers" via a
`Plug.Parsers :verify` hook. But Plug 1.21 removed `:verify` years ago — the
stash was dead code, so `raw_body` was always nil, the plug silently verified
only the four-part message, and any future bot POST with a body would have
401'd in production. Nothing caught it because no test pinned either side.

The fix was: contract tests on both sides (`src/server/bot.test.ts` for the
producer, body-hash cases in `bot_controller_test.exs` for the consumer), and
the mechanism repaired with Plug's actual hook (`:body_reader` in
`bot/lib/kingdombot_web/parsers.ex`). Today both ends are pinned: changing the
canonical string on either side fails a named test in the same CI run.

That is the standard: **a boundary without a pinning test is a boundary that
will drift.**

## The three optimization lenses

### Correctness (do this first)

- Validate at the trust edge. External payloads (Stripe, Resend, Sanity, Discord)
  and even cross-service payloads from our own other services get validated
  before use — shapes change independently of our deploys. `env.ts` (valibot),
  the defensive mappers in `src/lib/medusa.ts`/`src/lib/bot.ts`
  (`stringOrNull`/`finiteNumber`/`asRecord`), and Medusa route zod payloads
  are the established pattern.
- Fail closed. Every auth-adjacent boundary returns 503/401 on missing or
  invalid credentials, never opens. Unconfigured optional services (bot API,
  Medusa) return a friendly setup state instead of throwing.
- Make replay expensive: timestamp windows + body hashes (both HMAC envelopes)
  + idempotency keys on every send.

### Reliability

- Every outbound call carries a timeout: botApi 8 s, `requestAccountResource`
  10 s, the Medusa SDK wrapper `MEDUSA_TIMEOUT_MS`, heartbeats 5 s. New
  outbound boundaries get one; a stalled backend must not hang SSR or a cron.
- Sends are idempotent by key, and retries re-run the same workflow instead of
  creating duplicates (`order-confirmation-retries.ts` reprocesses the same
  failed notification row).
- Heartbeats distinguish "job ran" from "job succeeded" — ping only after
  success, and let silence alert (`src/server/heartbeat.ts`).
- Errors at boundaries are caught, logged with `captureException`, and mapped
  to user-facing views; they never leak secrets, headers, or raw bodies.

### Performance (measure before touching)

- Measure first: `bun run audit` numbers, Better Stack telemetry, and the
  dev-server diagnostics endpoint (`POST /__solid/diagnostics`). A boundary
  optimization without a before-number is a guess.
- Kill waterfalls by starting independent reads together
  (`getBotDashboard`'s parallel status+user calls are the exemplar) and by
  splitting code at the first-page/non-first-page boundary (lazy heads, lazy
  Turnstile, lazily imported `auth-client.ts`).
- Cache at the seam with a TTL that matches the truth's half-life (bot
  playback 5 s) and single-flight concurrent identical reads
  (`src/lib/flight.ts`).
- Convert every measured win into a budget: a Lighthouse threshold or a
  diagnostics-budget assertion in the nearest test. Wins without budgets
  silently regress.

## Standing gaps (good first boundary work)

1. `ensureAccountCustomer` identity-federation seam (Better Auth ↔ Medusa) has
   no seam test — the race protection (in-flight map) and credential
   derivation are untested.
2. The Resend `email.received` webhook signature path (`/api/webhooks/resend`)
   is untested; only the polling parser is.
3. `medusa/` has jest configured but no unit tests; the account middleware's
   verifier is currently pinned only from the Worker side. Adding jest unit
   tests for `verifyAccountSignature` (valid, stale, tampered body, missing
   raw body → 401) would close the loop.
4. Medusa notification idempotency (`store-credit-notice`, order confirmation)
   has no tests asserting the dedupe key shape.
