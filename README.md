# acw.rest

Source code for [acw.rest](https://acw.rest): a personal site, a newspaper-style
publication called **Noise**, a small shop, and the account system behind it.
It is one fullstack app — a Solid 2 site running as a Cloudflare Worker — plus
supporting services kept in this repo: a Medusa v2 commerce backend, a Sanity
Studio, and the Elixir/Phoenix Discord bot (`bot/`). The same Worker serves
`acw.rest`, `accounts.acw.rest` (auth only), and `dash.acw.rest` (the merged
account + bot dashboard); the bot's public surface is `discordbot.acw.rest`
(Discord interactions, public `/health`, and a Better Auth-gated status page).

This is the real production site, not a starter template. A few defaults
(domains, Sanity project, payment configuration, Better Stack org) are intentionally
tied to the live deployment; see [Self-hosting notes](#self-hosting-notes) if
you want to adapt it. Licensed under [MIT](./LICENSE).

## Highlights

- **Solid 2 + TanStack** — route files in `src/routes` use TanStack Router and
  TanStack Query over Solid server functions, with streaming SSR, single-flight
  mutations, and the no-JS form fallback.
- **Cloudflare Worker** — built with Vite, `cf`, and
  `@cloudflare/vite-plugin` from `virtual:solid-ssr-handler` (wrapped by
  `src/worker.ts` for scheduled maintenance and support polling); server
  secrets are declared in `cloudflare.config.ts`.
- **Accounts** — Better Auth email/password with required email verification
  (Resend), passkey MFA (required for every account), passkey sign-in,
  password reset, change-email, account deletion, Cloudflare Turnstile,
  Have I Been Pwned k-anonymity password checks, disposable-email blocking and
  email normalization (`better-auth-harmony`), last-login-method hints, admin
  roles, hashed API keys, JWTs, one-time sign-in links, and RFC 8628 device
  authorization, stored in Neon Postgres through Drizzle
  (`src/lib/auth-schema.ts`).
  `/account` renders store credit, orders, editable shipping addresses, saved
  cards and Cash App Pay, passkey management, gift cards, API keys/JWT,
  one-time links, admin tools for admins, and profile/security settings.
- **Curated Consumerism & subscriptions** — Medusa v2.25 storefront at `/things` and
  `/things/item/<handle>`, instant search backed by Medusa Search, and
  account-gated carts. Base ($5/month), Pro ($25/month), and Max ($100/month)
  memberships are Medusa products shown in `/things`; subscribe, switch, pause,
  cancel, or retry failed payments from `/dash/subscriptions`, paying with
  store credit or a saved Stripe card. Ordinary cart checkout is not connected
  yet; order confirmations and automatic store credit notices go out through
  Resend.
- **Support** — account-gated `/support` tickets: a user opens a ticket, the
  site owner receives it by email and replies from their mail client, and the
  Worker polls Resend's Receiving API every minute to append the reply to the
  ticket thread. Tickets/messages live in Neon (`src/lib/support-schema.ts`).
- **Noise and Sanity** — Sanity-backed posts (`/noise/<slug>`), a login gate
  and members-only posts, legal pages, direct-link marketing pages, and a
  one-way Medusa → Sanity product mirror. The Studio lives in `studio/`.
- **Site index** — `/index` and `/llms.txt` are rendered from the same catalog
  (`src/lib/site-index.ts`) combining static pages, places, and live shop
  products.
- **Observability** — Better Stack for errors, logs, metrics, traces, uptime
  monitors, heartbeats, and the public status page at `status.acw.rest` (all
  optional; telemetry is skipped when credentials are absent).
- **Quality gates** — Vitest suites, `bun check` typecheck, oxlint, and an accessibility
  + Lighthouse audit over every route.

> Upgrading an existing deployment? Apply `scripts/auth-mfa-migration.sql`,
> `scripts/auth-plugins-migration.sql`, `scripts/support-migration.sql`, and
> `scripts/auth-step-up-migration.sql` to the auth Postgres database before
> deploying the new Worker (adds the passkey MFA and plugin tables/columns,
> including `normalized_email` backfill, support tickets/messages, and
> `session.step_up_at` for the 15-minute passkey step-up that unlocks
> `accounts.acw.rest` and `dash.acw.rest`). The Worker cron then deletes
> unverified accounts after 24 hours, emails verified accounts that still need
> a passkey, and polls Resend every minute for owner replies to support tickets.

## Repository layout

| Path | What it is |
| --- | --- |
| `src/` | Storefront and Worker: routes, components, server functions, auth, lib, middleware, styles |
| `content/` | Markdown for the about page and logged places |
| `medusa/` | Medusa v2 commerce backend (separate Node 22 service with Postgres + Redis) |
| `medusa-mcp/` | Local stdio MCP server for managing the Medusa Admin API (wired into `.mcp.json` + `opencode.json`) |
| `studio/` | Sanity Studio v7 for Noise, legal/marketing pages, and the product mirror |
| `bot/` | Elixir/Phoenix Discord bot (Fly.io + `bot/edge/` Cloudflare Worker): gateway, slash commands, `/track` music embeds, sticky roles, bot API, gated status page; see `bot/README.md` |
| `scripts/audit.mjs` + `scripts/` | Route discovery, axe-core accessibility, and Lighthouse audits |
| `public/` | Static assets (`favicon.ico`, `robots.txt`, and `images/` for the favicon/touch/PWA icons, `og.jpg` social card, and `site.webmanifest`) |
| `DESIGN.md` | Design language and tokens derived from the radial nav wheel |
| `AGENTS.md` | Detailed engineering conventions, invariants, and operations notes |
| `.env.example` / `env.ts` | Root environment template and typed validation schema |

### Hosts and the login gate

- **`acw.rest` / `www.acw.rest`** — public without login: `/`, `/pod`,
  `/pod/:slug`, Noise (`/noise`, `/noise/:slug` — gated only by the existing
  NoiseGate `loginGating` / per-post `membersOnly` rules), `/legal*`,
  `/robots.txt`, `/llms.txt`, `/index`, `/things`, `/things/item/*`, `/who`,
  `/doohickeys`, `/places*`, `/credits`, `/pages/*`, static assets, auth/webhook
  APIs, and `/_server`. Everything else (`/cart`, `/support`, `/users*`)
  requires an MFA-verified Better Auth session and redirects to
  `accounts.acw.rest/login?redirect=<url>`. Relative post-auth targets resolve
  to the site origin in production; sign-in from the root has no redirect
  target and lands on the dashboard instead.
- **`accounts.acw.rest`** — auth only: `/login`, `/signup`, `/mfa` (email
  verification, passkey setup/challenge, and the step-up passkey check),
  `/device`, `/one-time-token`. Minimal acw shell (`AuthChrome`). Old
  `acw.rest` auth paths 308-redirect here.
- **`dash.acw.rest`** — the merged dashboard replacing the old `acw.rest/account`
  and `dash.bot.acw.rest` (the old host now 308-redirects here). Requires a signed-in session plus a passkey
  assertion from the last 15 minutes (stale step-up redirects to
  `accounts.acw.rest/mfa?stepup=1&redirect=...`). Sections: Overview, Shop
  (store credit, orders, addresses, payment methods, gift cards),
  Subscriptions (Base/Pro/Max plans, current plan, store credit or saved card
  funding, pause/resume/cancel, failed-payment retry), Connections
  (Discord/Spotify/GitHub), Bot (status, membership, now playing),
  Notifications, Security, Developer, Admin. Uses a 9-item dashboard variant of
  the radial nav wheel.
- **`discordbot.acw.rest`** — the bot's edge Worker: Discord interactions
  (`/interactions`), public `/health`, GET/HEAD proxied to Fly for the restyled
  status page (Better Auth-gated, MFA session required) and the stateless
  OAuth callbacks `/auth/:provider/callback`.
- The bot talks to the dashboard through a service-authenticated JSON API
  (`/api/bot/*`, HMAC with `BOT_API_SECRET`); the Worker never sends a
  browser-supplied Discord id and only calls it after Better Auth + step-up.
  Discord linking uses Better Auth's Discord provider (`linkSocial`, same app
  as the bot) and the `account` row with `providerId: "discord"` is the
  identity bridge to the bot's linked-account store.

### Routes

| Route | Purpose |
| --- | --- |
| `/` | Home with the radial navigation wheel |
| `/doohickeys` | ACW's doohickeys — projects built by acw |
| `/noise`, `/noise/<slug>` | Sanity-backed publication; may be gated or members-only |
| `/places`, `/places/<place>` | Markdown-logged places |
| `/things`, `/things/item/<handle>` | Curated Consumerism — Medusa storefront; accepts handles or `prod_` ids |
| `/cart` | Account-gated cart (login-gated by the middleware, redirects to `accounts.acw.rest/login?redirect=...`) |
| `/legal`, `/legal/<slug>` | Legal documents managed in Sanity |
| `/pages/<slug>` | Direct-link marketing pages (`/pages` and `/pages/` redirect to `/things`) |
| `/login`, `/signup` | Auth forms on `accounts.acw.rest` (password sign-in, passkey sign-in, HIBP check, last-login hint, device-code link); `acw.rest/login` 308s there |
| `/mfa` | Required email verification → passkey MFA setup/challenge gate, plus the step-up passkey check (`?stepup=1`) |
| `/device` | Signed-in device authorization approval page (`user_code`; requires a fresh passkey step-up) |
| `/one-time-token` | Verifies a single-use sign-in link and redirects |
| `/dash/*` | Internal dashboard routes (`/dash`, `/dash/shop`, `/dash/subscriptions`, `/dash/connections`, `/dash/bot`, `/dash/notifications`, `/dash/security`, `/dash/developer`, `/dash/admin`); `dash.acw.rest/<section>` maps to them in production, localhost serves `/dash/*`. `acw.rest/account` 308s to `dash.acw.rest` |
| `/support` | Account-gated support tickets and email-backed reply threads (stays on acw.rest behind the global gate) |
| `/who`, `/credits` | About page (`content/about.md`) and colophon |
| `/index`, `/llms.txt` | Human-readable and markdown site indexes |
| `/users`, `/users/<id>` | Demo user directory from the fullstack template |

## Requirements

- [Bun](https://bun.sh) (this repo's lockfiles are `bun.lock`; developed with Bun 1.5)
- Cloudflare `cf` CLI 1.x for `cf dev`, `cf build`, and deploys (pinned as a
  dev dependency; `cf login` is needed for deployment)
- Node.js 22+ and Docker if you run the Medusa backend locally
- Chromium for `bun run audit` (`CHROME_PATH` overrides browser discovery)

The root app needs values for the required server/client env vars listed in
`.env.example` and validated by `env.ts`. The Medusa and Sanity integrations are
optional for basic frontend work: the shop shows a setup notice when Medusa is
not configured, and Better Stack telemetry is skipped when its credentials are absent.

## Getting started

```bash
bun install
cp .env.example .env
# Fill in the required values in .env (see below).
bun run dev
```

Open <http://localhost:3000>. `bun run dev` runs `cf dev` — Vite with streaming
SSR in the local Workers runtime (`workerd`). The route tree
(`src/routeTree.gen.ts`) regenerates as files under `src/routes` change.

Key variables in `.env` (full comments in `.env.example` and validation rules
in `env.ts`):

- **Auth/session secrets**: `SESSION_SECRET` (comma-separated rotation list;
  generate with `openssl rand -base64 32`), `BETTER_AUTH_SECRET`,
  `BETTER_AUTH_URL` (`http://localhost:3000` locally,
  `https://accounts.acw.rest` in production — the auth origin, with the
  session cookie shared across `.acw.rest`), `BETTER_AUTH_API_KEY`, and
  optional `BETTER_AUTH_ADMIN_USER_IDS` (bootstrap admin user ids) /
  `DEVICE_AUTH_CLIENT_IDS` (default `acw-cli,acw-mcp`)
- **Discord linking** (optional): `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET`
  for the same Discord app as the bot (Better Auth Discord provider, link-only
  from `dash.acw.rest/connections`; redirect URL
  `https://accounts.acw.rest/api/auth/callback/discord`)
- **Bot API** (optional): `BOT_API_URL` (Fly origin, e.g.
  `https://kingdombot.fly.dev`) and `BOT_API_SECRET` (shared HMAC secret, same
  value as the Fly secret on `bot/`)
- **Database**: `DATABASE_URL` — Neon Postgres connection string for the Better
  Auth / account / cart tables
- **Turnstile**: `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES` (include
  `accounts.acw.rest` in production), and the public
  `VITE_TURNSTILE_SITE_KEY` (the `VITE_` prefix means baked into the client
  bundle; never put secrets there)
- **Email**: `RESEND_API_KEY` (sending), `RESEND_RECEIVING_API_KEY`
  (full-access key for reading inbound support replies), optional `EMAIL_FROM`,
  `SUPPORT_INBOX_EMAIL` (owner inbox(es), default `a@acw.rest`),
  `SUPPORT_REPLY_DOMAIN` (managed Resend receiving domain, default
  `ringole.resend.app`), and optional `RESEND_WEBHOOK_SECRET` (only needed if a
  Resend `email.received` webhook is configured; the Worker polls otherwise)
- **Shop** (optional locally): `MEDUSA_BACKEND_URL`, `MEDUSA_PUBLISHABLE_KEY`,
  `MEDUSA_CUSTOMER_SECRET`, `ACCOUNT_API_SECRET` (shared with Medusa for signed
  account read/write requests), and production-only Cloudflare Access service
  token vars `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`
- **Stripe saved methods** (public, baked at build): `VITE_STRIPE_PUBLISHABLE_KEY`
  (`pk_live_...`) enables the account dashboard card and Cash App Pay forms; the
  server-side Stripe key stays in Medusa (`STRIPE_API_KEY`)
- **Better Stack** (optional): `BETTERSTACK_DSN`, `BETTERSTACK_ENVIRONMENT`,
  `VITE_BETTERSTACK_JS_TAG_TOKEN`, `BETTERSTACK_OTEL_ENDPOINT`,
  `BETTERSTACK_OTEL_TOKEN`, `BETTERSTACK_HEARTBEAT_AUTH_MAINTENANCE_URL`,
  `BETTERSTACK_HEARTBEAT_SUPPORT_EMAIL_POLL_URL`, and build-time
  `BETTERSTACK_API_TOKEN` / `BETTERSTACK_SOURCEMAPS_URL` / `BETTERSTACK_RELEASE`

Server variables are read from `process.env` at boot and validated then, so
secrets rotate without rebuilding. `VITE_` client variables are validated and
baked at build time.

## Root scripts

| Script | What it does |
| --- | --- |
| `bun run dev` | `cf dev` — local Worker dev server on <http://localhost:3000> |
| `bun run build` | `cf build` — emits Cloudflare Build Output in `.cloudflare/output/v1` |
| `bun run preview` / `bun run serve` | `vite preview` of the built Worker |
| `bun run deploy` | `cf deploy --secrets-file .env.production.json` (requires the gitignored production secrets JSON) |
| `bun run test` / `bun run test:run` | Vitest watch / single run (client jsdom + server node projects) |
| `bun run typecheck` | `bun check` (replaces `tsc --noEmit`) |
| `bun run lint` | oxlint on `src` and `cloudflare.config.ts` |
| `bun run audit` | Builds and serves the Worker, then runs axe-core and Lighthouse audits (results in `audit-results/`, gitignored) |
| `bun run audit:a11y` / `bun run audit:lighthouse` | Run one audit half |
| `bun run cf-typegen` | Regenerates Worker binding types |
| `bun run medusa:up` / `medusa:down` | Start/stop local Postgres + Redis (`medusa/docker-compose.yml`) |
| `bun run medusa:migrate` | Run Medusa migrations and initial seed |
| `bun run medusa:seed` | Add optional demo products |
| `bun run medusa:dev` | Start Medusa locally on <http://localhost:9000> |

`.env.production.json` is a JSON secrets file rather than dotenv on purpose:
`cf deploy` lets matching shell environment values override dotenv values. It
must set `BETTER_AUTH_URL=https://acw.rest` and
`TURNSTILE_HOSTNAMES=acw.rest,www.acw.rest` for production.

## Accounts and email

- `/login` and `/signup` render `src/components/AuthPage.tsx`; `/mfa` renders
  `src/components/MfaPage.tsx`; `/device` renders the device-code approval page
  (`DevicePage.tsx`) and `/one-time-token` verifies single-use sign-in links
  (`OneTimeTokenPage.tsx`). The Better Auth handler is mounted at `/api/auth/*`
  (`src/api/auth/[...all].ts`) and the client lives in
  `src/lib/auth-client.ts`. Plugins in `src/lib/auth.ts`: `dash`, `passkey`,
  `captcha`, `haveIBeenPwned`, `emailHarmony` (`better-auth-harmony`, free and
  local — blocks disposable domains and stores `normalized_email`), `admin`,
  `apiKey` (`@better-auth/api-key`), `lastLoginMethod`, `oneTimeToken`
  (hashed, 5-minute single-use), `jwt` (`/api/auth/token` + `/api/auth/jwks`;
  no per-session JWT header), `deviceAuthorization` (RFC 8628, client ids from
  `DEVICE_AUTH_CLIENT_IDS`), and `bearer`. `testUtils()` is only used in a
  test-only memory-adapter instance.
- Passwords are checked against Have I Been Pwned on sign-up, password change,
  and password reset. The sign-up screen preflights with the same k-anonymity
  range API (`src/lib/hibp.ts`): only the first five hex characters of the
  password's SHA-1 hash are sent, never the password or full hash; the server
  plugin rejects compromised passwords even if the client check is bypassed.
  The login screen shows the last-used login method and links to `/device` for
  device-code sign-in; `/account` adds API key management, JWT issuance,
  one-time links, and (for admins) user ban/unban and session revocation.
- Email verification is required (`sendOnSignUp` / `sendOnSignIn`,
  `autoSignInAfterVerification`); verification links land on
  `/mfa?verified=1`. After verifying email, every account must set up a
  passkey (Face ID/Touch ID/Windows Hello, a physical security key, or a
  password manager) before using account features. Password sign-in creates a
  pending session that must be upgraded by a passkey challenge (or a first
  passkey enrollment); passkey-only sign-in is supported from `/login`.
  `src/routes/__root.tsx` redirects any signed-in account that has not
  completed email verification + passkey MFA to `/mfa`, and server account
  helpers (`src/server/account.ts`) refuse pending sessions. Signing up with an
  existing address notifies the existing account holder rather than revealing
  the account.
- The Worker's scheduled handler (`src/worker.ts`, crons `*/5 * * * *` and
  `* * * * *` in `cloudflare.config.ts`) deletes unverified accounts older
  than 24 hours and emails verified accounts without a passkey a one-time link
  to `/mfa` (`mfa_reminder_sent_at` prevents repeats). The minute cron also
  polls Resend for support ticket replies. The schema migrations are in
  `scripts/auth-mfa-migration.sql` (`passkey` table + `session.mfa_verified` +
  `user.mfa_reminder_sent_at`), `scripts/auth-plugins-migration.sql` (admin
  columns, `normalized_email` backfill, `jwks`, `device_code`, `apikey`), and
  `scripts/support-migration.sql` (`support_ticket`, `support_message`).
  Device authorization sessions are created MFA-verified because only an
  MFA-verified browser session can approve a device code.
- Transactional email is sent through Resend (`src/lib/email.ts`):
  verification, password reset, existing-signup notice, email change, and the
  required MFA/passkey reminder. Sends are awaited inside Better Auth callbacks
  so Worker requests don't drop them.
- Turnstile protects sign-in/sign-up/password-reset; the widget lazily loads on
  first interaction (or a short fallback timer) and holds submission until a
  token is available.
- `/account` requires a session and manages profile name, email verification,
  passkeys (add/list/remove; the last passkey cannot be removed), password
  (Have I Been Pwned checked), notification preferences, change-email, and
  account deletion, plus developer access (API keys and JWT), one-time
  sign-in links, and admin tools when the account is an admin, plus shop
  panels: store credit, orders, gift cards, editable shipping/billing addresses
  (add, edit, delete, default), and Stripe saved payment methods (cards via
  Card Element, Cash App Pay via Cash App's authorization flow, set default,
  remove). Subscriptions live in their own dashboard section/page. Optional
  product-update/newsletter preferences are stored in Neon
  (`src/lib/notifications.ts`); transactional emails are always sent. Shop and
  subscription panels call signed Medusa endpoints: addresses and saved payment
  methods use the Worker-provisioned canonical Medusa customer
  (`provisionCustomerSdk`), while store credit/orders/subscriptions/gift cards
  resolve all matching customers by the verified account email. Each panel
  handles loading, unconfigured, empty, and error states; without
  `VITE_STRIPE_PUBLISHABLE_KEY` the add form is disabled while saved methods
  still list.
- `/cart` is account-gated: `beforeLoad` redirects signed-out visitors and
  every cart server function calls `requireAccount()`. The server maps Better
  Auth user ids to Medusa carts/customers in the Neon `account_cart` table
  (`src/lib/shop-schema.ts`); the cart id never comes from the client.

## Support tickets

`/support` (`src/routes/support.tsx` + `src/components/SupportPage.tsx`) is
account-gated like `/cart`. Signed-in users open a ticket and reply in-thread;
every ticket/message is scoped to the account in `support_ticket` /
`support_message` (`src/lib/support-schema.ts`, `scripts/support-migration.sql`).
Creating a ticket or posting a reply emails the owner inbox
(`SUPPORT_INBOX_EMAIL`) with a `Reply-To` of
`ticket+<reply_token>@<SUPPORT_REPLY_DOMAIN>`, using the Resend-managed
receiving domain so apex MX records stay untouched.

The Worker's one-minute cron (`src/worker.ts`, separate from the five-minute
auth-maintenance cron) calls `runSupportEmailPoll` in
`src/server/support-inbound.ts`. It lists recent Resend received emails, keeps
only mail from the configured owner inbox(es) addressed to a ticket Reply-To,
fetches the body with `RESEND_RECEIVING_API_KEY`, strips quoted history, and
appends the response as a support message. Duplicate polling/webhook retries
are ignored via the unique `email_message_id` column. A signed
`POST /api/webhooks/resend` endpoint (`RESEND_WEBHOOK_SECRET`) is also available
for deployments that can add a Resend `email.received` webhook; the current
Resend plan's webhook limit is full, so polling is the active path.

## Shop (Medusa)

The Medusa v2 backend lives in `medusa/` as a separate Node service. To run it
locally alongside the storefront:

```bash
bun run medusa:up
cp medusa/.env.template medusa/.env
# Fill JWT_SECRET, COOKIE_SECRET, and AUTH_MFA_ENCRYPTION_KEY in medusa/.env
(cd medusa && bun install)
bun run medusa:migrate     # migrations + initial store, region, key, starter products
bun run medusa:seed        # optional: 50 extra demo products
bun run medusa:dev         # Medusa API on http://localhost:9000 (admin at /app)
```

Then set these in the root `.env` (get the publishable key from Medusa admin
Settings → Publishable API Keys or the `api_key` table):

```dotenv
MEDUSA_BACKEND_URL=http://localhost:9000
MEDUSA_PUBLISHABLE_KEY=pk_...
MEDUSA_CUSTOMER_SECRET=<random secret>
ACCOUNT_API_SECRET=<random 32+ byte shared secret, same as medusa/.env>
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_... # or pk_live_... for production
```

The Worker talks to Medusa only server-side through `@medusajs/js-sdk`
(`src/lib/medusa.ts`, server functions in `src/lib/shop.ts`). On first cart use,
a Medusa customer is auto-created for the Better Auth account using credentials
derived from `MEDUSA_CUSTOMER_SECRET`, so users never sign in twice. Seeded
products carry `metadata.test_item = true`, which the storefront shows as a
"Test item" badge.

Other integrations, documented in [medusa/README.md](./medusa/README.md):

- **Search**: Medusa Search's PostgreSQL provider with the `product` index in
  `medusa/src/search/product.ts`, exposed at `POST /store/search` and called by
  the shop search widget.
- **Payments**: when `STRIPE_API_KEY` (or `STRIPE_SECRET_KEY`) is set, the
  Stripe provider registers with dynamic payment methods and webhook
  `/hooks/payment/stripe_stripe`. The account dashboard reuses the Stripe
  provider's saved payment methods: a Stripe account holder is linked to the
  Medusa customer (`customer_account_holder`), cards use SetupIntents + Stripe.js
  Card Element; Cash App Pay uses a `cashapp` SetupIntent +
  `confirmCashappSetup(..., { handleActions: false })` to show our own "Open
  Cash App" link (new tab) and QR code, poll `retrieveSetupIntent` until it
  succeeds, and offer "Get a new code" refresh/retry with authorization terms.
  The default payment method is stored on the Stripe
  customer (`invoice_settings.default_payment_method`). Cash App Pay requires the
  Stripe account's US Cash App Pay capability; Revolut Pay is not available for
  this US account.
- **Notifications**: custom Resend Notification Module provider
  (`medusa/src/modules/resend`) for `order.placed` order confirmations and a
  scheduled `store-credit-notices` job that emails each new store credit
  transaction once (`sendStoreCreditNoticeWorkflow`, template
  `store-credit-notice`). Admin crediting never blocks on email; a manual
  resend lives on the Store Credit Account details page via
  `POST /admin/store-credit-accounts/:id/notify`.
- **Sanity product sync**: one-way sync on product create/update/delete into
  Sanity `product` documents (`medusa/src/lib/sanity-sync.ts`); backfill with
  `bun run sanity:sync` inside `medusa/`. If the token is unset, sync is skipped
  without failing product writes.

### Managing Medusa with MCP

The local stdio MCP server in `medusa-mcp/` gives agents a guarded Admin API
toolset (products/variants, orders/fulfillment, inventory, customers,
categories/collections, promotions, price lists, Reorder subscriptions and
plan offers, store credit accounts, and a `medusa_request` escape hatch for
other plugin routes). It is installed in `.mcp.json` (Claude Code) and
`opencode.json` (OpenCode) with no secrets in either file. See
[medusa-mcp/README.md](./medusa-mcp/README.md) for the full tool and safety
reference. To connect it:

```bash
cd medusa-mcp && bun install
cp .env.example .env
# add a secret API key (sk_...) from Medusa Admin -> Settings -> Developer ->
# Secret API Keys, plus CF_ACCESS_CLIENT_ID/SECRET for the production backend
bun run check
```

## Noise, legal pages, and Studio

Noise, legal pages, marketing pages, and the product mirror are stored in the
Sanity project `dsjkd3nk` / dataset `production` and read publicly over GROQ on
the server (`src/server/sanity.ts`, `src/server/noise.ts`,
`src/lib/queries.ts`). The checked-in project/dataset defaults are
`acw.rest`'s; change them for your own deployment (see
[Self-hosting notes](#self-hosting-notes)).

- `/noise` shows a masthead, featured lead story, numbered dispatches, and a
  sponsored-links widget. Posts render Portable Text with images, pull quotes,
  yells, product cards, and sponsored links (`src/components/NoiseBlocks.tsx`).
- The `noiseSettings` singleton controls masthead copy, the site-wide
  `loginGating` switch and message, and default sponsored links. Individual
  posts can set `membersOnly`. Signed-out readers see
  `src/components/NoiseGate.tsx` with auth links that return to the post.
- `/legal` lists `legalPage` documents sorted by optional order then title;
  `/legal/<slug>` renders one with a last-updated date. `page` documents render
  at `/pages/<slug>` (marketing/product pages with optional cover image and
  product embeds); the bare `/pages` path redirects to `/things` in middleware.
- Medusa products sync one-way into read-only `product` documents
  (`medusa-product-<medusaId>`) used by product embeds; Medusa remains
  authoritative for price and cart.

The Studio source is in `studio/` (Sanity Studio v7). Run and deploy it from
`studio/` as described in [studio/README.md](./studio/README.md):

```bash
cd studio
bun install
bun run dev          # http://localhost:3333
bun run build        # writes dist/
cf deploy ./dist     # deploys the assets-only Worker acw-studio to s.acw.rest
```

When schema changes ship, also deploy the schema manifest with a token that has
`deployStudio`/`deploySchema` access:

```bash
SANITY_AUTH_TOKEN=<token> ./node_modules/.bin/sanity schemas deploy --workspace default
```

## Index and llms.txt

`/index` is a human-readable rendering of the site's `llms.txt` catalog.
`/llms.txt` is generated on demand in `src/middleware.ts` from
`src/lib/site-index.ts` using absolute URLs from the request origin and a
five-minute cache. The catalog combines the curated static pages, the summary
from `content/about.md`, every `content/places/*.md` entry, and live Medusa
products when the backend is reachable. Every page's `<head>` links both files
with `rel="index"` and `rel="alternate" type="text/markdown"`. New places and
products appear automatically; add new static pages in `src/lib/site-index.ts`.

## Design and rendering

- The visual language is documented in [DESIGN.md](./DESIGN.md) and extracted
  from the radial nav wheel in `src/components/Nav.tsx`: monochrome
  black/white inversion, hairline borders, zero-radius geometry, mono chrome
  with serif prose, and native browser primitives (dialog, View Transitions,
  `light-dark()`, scroll-driven CSS). Tokens and shared primitives live in
  `src/App.css` — don't add one-off colors, radii, shadows, or webfonts.
- `src/Document.tsx` inlines the minified global stylesheet (`src/App.css`),
  the matched route stylesheet (`src/styles/<route>.css`), and the pre-paint
  theme bootstrap (`src/theme.js`) through the `virtual:document-assets` Vite
  plugin, so there are no render-blocking CSS/theme requests.
- Route components import their CSS as `?raw` and render it via
  `src/lib/route-styles.tsx`; SPA navigation injects the destination stylesheet
  once after the global sheet, preserving SSR cascade order.
- Every route sets a title and meta description with `pageHead()` from
  `src/lib/meta.ts`; `src/components/ServerHead.tsx` and
  `src/components/ClientHead.tsx` keep title, description, canonical, Open
  Graph, and Twitter Card tags in sync on server renders and client
  navigations (built by `src/lib/head.ts`). Brand assets live in
  `public/images/`: the astronaut `favicon.png` (512px), `favicon-16x16.png`,
  `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192.png`, the 1200×630
  `og.jpg` card, and `site.webmanifest`; `public/favicon.ico` carries the
  16/32/48px icon. Keeping the images under `/images/` means they inherit the
  edge static-cache rule and rate-limit exclusion.

## Testing and audits

```bash
bun run test:run        # 2 Vitest projects: client/jsdom and server/node
bun run typecheck       # bun check
bun run lint            # oxlint
bun run audit           # build + axe-core a11y + Lighthouse (needs Chromium)
```

- Unit/component tests cover markdown parsing, nav math, places, meta/head
  helpers, noise helpers, site index/llms.txt, money formatting, flight
  planning/reporting, Markdown semantics, Noise block semantics and inline
  marks, AppLink navigation/active state, NoiseGate redirects, component-level
  axe checks (`src/test/a11y.ts`), and the server suites for sessions, Sanity
  loading, legal/marketing page loaders, and Noise gating
  (`src/server/*.test.ts`). `vitest-setup.ts` registers jest-dom,
  `@solidjs/diagnostics/vitest` matchers, and `afterEach(cleanup)`;
  `src/test/router.tsx` provides a lightweight real router for component tests.
- `bun run audit` builds the Worker, serves it through a local compression proxy,
  and discovers routes from `/llms.txt`. Axe audits every route in dark and light
  themes, the open nav dialog and info pane, auth forms, client-side navigation
  and title updates, theme persistence, route guards, and console errors.
  Lighthouse runs mobile on every route and desktop on `/` with budgets
  (accessibility/best-practices/SEO 100, mobile performance ≥ 0.75, LCP ≤ 2.5s,
  TBT ≤ 1.5s, CLS ≤ 0.01, desktop performance ≥ 0.95, LCP ≤ 1.5s, TBT ≤ 300ms).
  Results go to the gitignored `audit-results/`. Tunables (`AUDIT_URL`,
  `AUDIT_PORT`, `AUDIT_ROUTES`, `AUDIT_PERF_MIN`, `AUDIT_LCP_MS`,
  `AUDIT_TBT_MS`, `AUDIT_CLS`, `AUDIT_DESKTOP`, and `AUDIT_DESKTOP_*`) are
  documented at the top of `scripts/audit.mjs`; see `AGENTS.md` for thresholds.
- CI (`.github/workflows/ci.yml`) runs tests, typecheck, lint, and build on
  pushes and pull requests. The build step supplies Cloudflare's public
  always-pass Turnstile test site key as `VITE_TURNSTILE_SITE_KEY` (the build
  validates the client env; CI never deploys).

## Deployment overview

- **Web app**: Cloudflare Worker `acwrest` serving `acw.rest`,
  `www.acw.rest`, `accounts.acw.rest`, and `dash.acw.rest` (www 308-redirects
  to the apex; the host gate lives in `src/middleware.ts`). Deploy with
  `bun run deploy`, which builds and applies the Worker plus the secrets in
  `.env.production.json`. Worker secrets are declared in `cloudflare.config.ts`
  and include `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET` and
  `BOT_API_URL`/`BOT_API_SECRET` for the bot integration; Cloudflare DNS keeps
  the Resend/mail records while the Worker owns the custom domains. Add
  `accounts.acw.rest` and `dash.acw.rest` to the `acw.rest custom firewall`
  cloud-IP exemptions (like `discordbot.acw.rest`). The retired
  `dash.bot.acw.rest` host stays attached to the `acwrest` Worker only so its
  TLS certificate is issued; a zone dynamic redirect rule sends every path to
  `dash.acw.rest` (the Worker middleware redirects too if the rule is absent).
- **Bot**: Fly app `kingdombot` (`bot/`, one always-on Machine) plus the
  `kingdombot-edge` Worker on `discordbot.acw.rest`; see `bot/README.md`.
  Root workflows `.github/workflows/bot-ci.yml` and `bot-deploy.yml` test and
  deploy `bot/` and `bot/edge/`.
- **Shop backend**: Medusa runs on Fly app `acw-medusa` at `https://a.acw.rest`
  (`medusa/fly.toml`, `medusa/Dockerfile`), backed by its own Neon database and
  Upstash Redis. `a.acw.rest` is protected by Cloudflare Access (account-member
  allow policy plus a service-token policy for the Worker), and the Worker sends
  `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` on every Medusa request.
  See `medusa/README.md` for Fly secrets and deploy steps.
- **Studio**: assets-only Worker `acw-studio` at `https://s.acw.rest`, behind
  the same Cloudflare Access application as `a.acw.rest`.
- **Observability**: Better Stack Error tracking for the browser, Worker,
  Medusa, and Discord bot (Sentry-compatible SDK DSNs), Better Stack
  OpenTelemetry for logs, metrics, and traces, Cloudflare Workers Observability
  destinations `betterstack-logs` / `betterstack-traces`, uptime monitors,
  scheduled-job heartbeats, and the public status page at `status.acw.rest`.
  Optional source maps upload via `BETTERSTACK_API_TOKEN` and
  `BETTERSTACK_SOURCEMAPS_URL` (org/project default to team `t659609` and app
  `3015275` in `vite.config.ts`).
- **Rate limiting**: the `acw.rest` zone ruleset allows 200 non-static
  requests per 10s per IP+colo and excludes static asset bursts
  (`/assets/`, `/static/`, `/app/assets/`, `/images/`, `/favicon.ico`) so page
  loads, Studio, and the Medusa admin can load their chunks without 429s.

## Self-hosting notes

The MIT license lets you reuse and adapt this code, but it is built around
`acw.rest`'s live accounts. Before deploying your own copy, replace the
site-specific values and use your own credentials:

- **Domains**: `acw.rest`, `www.acw.rest`, `accounts.acw.rest`, and
  `dash.acw.rest` in `cloudflare.config.ts`, `src/lib/hosts.ts` (surface rules
  and origins), `src/lib/auth.ts` (`trustedOrigins`, passkey rpID/origins),
  `studio/sanity.config.ts`, `bot/` config, and email/CORS defaults in env
  templates.
- **Sanity project**: `dsjkd3nk` / `production` in `src/server/sanity.ts`,
  `studio/sanity.config.ts`, `studio/sanity.cli.ts`, and the defaults in
  `medusa/src/lib/sanity-sync.ts` / `medusa/.env.template`.
- **Better Stack**: the organization/team, telemetry source, error-tracking
  applications, status page, monitors, heartbeats, and Cloudflare destinations
  are documented in `AGENTS.md`; override the source-map org/project in
  `vite.config.ts` or with `BETTERSTACK_ORG` / `BETTERSTACK_PROJECT`.
- **Stripe**: default Payment Method Configuration id in
  `medusa/medusa-config.ts` / `medusa/.env.template`.
- **Secrets and accounts**: create your own Cloudflare Worker and Access app,
  Neon databases, Better Auth Infrastructure app, Turnstile widget, Resend
  domain, Upstash Redis, Better Stack projects, Sanity dataset, and Stripe account.
  Never reuse the production credentials or `.env.production.json`.

## Contributing, security, and license

- Contributions are welcome under [CONTRIBUTING.md](./CONTRIBUTING.md).
- Please report vulnerabilities privately per [SECURITY.md](./SECURITY.md), not
  in a public issue.
- Community expectations are in [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Source is available under the [MIT License](./LICENSE).
