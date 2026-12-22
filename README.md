# acw.rest

Source code for [acw.rest](https://acw.rest): a personal site, a newspaper-style
publication called **Noise**, a small shop, and the account system behind it.
It is one fullstack app — a Solid 2 site running as a Cloudflare Worker — plus
two supporting services kept in this repo: a Medusa v2 commerce backend and a
Sanity Studio.

This is the real production site, not a starter template. A few defaults
(domains, Sanity project, payment configuration, Sentry org) are intentionally
tied to the live deployment; see [Self-hosting notes](#self-hosting-notes) if
you want to adapt it. Licensed under [MIT](./LICENSE).

## Highlights

- **Solid 2 + TanStack** — route files in `src/routes` use TanStack Router and
  TanStack Query over Solid server functions, with streaming SSR, single-flight
  mutations, and the no-JS form fallback.
- **Cloudflare Worker** — built with Vite, `cf`, and
  `@cloudflare/vite-plugin` from `virtual:solid-ssr-handler`; server secrets
  are declared in `cloudflare.config.ts`.
- **Accounts** — Better Auth email/password with required email verification
  (Resend), password reset, change-email, account deletion, Cloudflare
  Turnstile, and Neon Postgres storage through Drizzle (`src/lib/auth-schema.ts`).
- **Shop** — Medusa v2.25 storefront at `/shop` and `/shop/item/<handle>`,
  instant search backed by Medusa Search, and account-gated carts. Checkout
  supports Stripe when configured, and order confirmations go out through
  Resend.
- **Noise and Sanity** — Sanity-backed posts (`/noise/<slug>`), a login gate
  and members-only posts, legal pages, direct-link marketing pages, and a
  one-way Medusa → Sanity product mirror. The Studio lives in `studio/`.
- **Site index** — `/index` and `/llms.txt` are rendered from the same catalog
  (`src/lib/site-index.ts`) combining static pages, places, and live shop
  products.
- **Observability** — Sentry for the browser, Worker, and Medusa backend (DSNs
  optional), with optional source-map upload at build time.
- **Quality gates** — Vitest suites, `tsrs` typecheck, oxlint, and an accessibility
  + Lighthouse audit over every route.

## Repository layout

| Path | What it is |
| --- | --- |
| `src/` | Storefront and Worker: routes, components, server functions, auth, lib, middleware, styles |
| `content/` | Markdown for the about page and logged places |
| `medusa/` | Medusa v2 commerce backend (separate Node 22 service with Postgres + Redis) |
| `medusa-mcp/` | Local stdio MCP server for managing the Medusa Admin API (wired into `.mcp.json` + `opencode.json`) |
| `studio/` | Sanity Studio v7 for Noise, legal/marketing pages, and the product mirror |
| `scripts/audit.mjs` + `scripts/` | Route discovery, axe-core accessibility, and Lighthouse audits |
| `public/` | Static assets (`favicon.ico`, `robots.txt`) |
| `DESIGN.md` | Design language and tokens derived from the radial nav wheel |
| `AGENTS.md` | Detailed engineering conventions, invariants, and operations notes |
| `.env.example` / `env.ts` | Root environment template and typed validation schema |

### Routes

| Route | Purpose |
| --- | --- |
| `/` | Home with the radial navigation wheel |
| `/things` | Projects and things |
| `/noise`, `/noise/<slug>` | Sanity-backed publication; may be gated or members-only |
| `/places`, `/places/<place>` | Markdown-logged places |
| `/shop`, `/shop/item/<handle>` | Medusa storefront; accepts handles or `prod_` ids |
| `/cart` | Account-gated cart (redirects to `/login?redirect=/cart`) |
| `/legal`, `/legal/<slug>` | Legal documents managed in Sanity |
| `/pages/<slug>` | Direct-link marketing pages (`/pages` and `/pages/` redirect to `/shop`) |
| `/login`, `/signup`, `/account` | Auth and account area (profile, email, password, notifications, deletion) |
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
not configured, and Sentry is skipped when its DSN is absent.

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
  `BETTER_AUTH_URL` (`http://localhost:3000` locally),
  `BETTER_AUTH_API_KEY`
- **Database**: `DATABASE_URL` — Neon Postgres connection string for the Better
  Auth / account / cart tables
- **Turnstile**: `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES`, and the public
  `VITE_TURNSTILE_SITE_KEY` (the `VITE_` prefix means baked into the client
  bundle; never put secrets there)
- **Email**: `RESEND_API_KEY`, optional `EMAIL_FROM`
- **Shop** (optional locally): `MEDUSA_BACKEND_URL`, `MEDUSA_PUBLISHABLE_KEY`,
  `MEDUSA_CUSTOMER_SECRET`, and production-only Cloudflare Access service token
  vars `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`
- **Sentry** (optional): `SENTRY_DSN`, `VITE_SENTRY_DSN`, and build-time
  `SENTRY_AUTH_TOKEN` / `SENTRY_RELEASE`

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
| `bun run typecheck` | `tsrs --noEmit --fast` |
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

- `/login` and `/signup` render `src/components/AuthPage.tsx`; the Better Auth
  handler is mounted at `/api/auth/*` (`src/api/auth/[...all].ts`) and the
  client lives in `src/lib/auth-client.ts`.
- Email verification is required (`sendOnSignUp` / `sendOnSignIn`,
  `autoSignInAfterVerification`); verification links land on
  `/account?verified=1`, and signing up with an existing address notifies the
  existing account holder rather than revealing the account.
- Transactional email is sent through Resend (`src/lib/email.ts`):
  verification, password reset, existing-signup notice, and email change.
  Sends are awaited inside Better Auth callbacks so Worker requests don't drop
  them.
- Turnstile protects sign-in/sign-up/password-reset; the widget lazily loads on
  first interaction (or a short fallback timer) and holds submission until a
  token is available.
- `/account` requires a session and manages profile name, email verification,
  password, notification preferences, change-email, and account deletion.
  Optional product-update/newsletter preferences are stored in Neon
  (`src/lib/notifications.ts`); transactional emails are always sent.
- `/cart` is account-gated: `beforeLoad` redirects signed-out visitors and
  every cart server function calls `requireAccount()`. The server maps Better
  Auth user ids to Medusa carts/customers in the Neon `account_cart` table
  (`src/lib/shop-schema.ts`); the cart id never comes from the client.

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
  `/hooks/payment/stripe_stripe`.
- **Notifications**: custom Resend Notification Module provider
  (`medusa/src/modules/resend`) plus the `order.placed` subscriber/workflow for
  order confirmation emails.
- **Sanity product sync**: one-way sync on product create/update/delete into
  Sanity `product` documents (`medusa/src/lib/sanity-sync.ts`); backfill with
  `bun run sanity:sync` inside `medusa/`. If the token is unset, sync is skipped
  without failing product writes.

### Managing Medusa with MCP

The local stdio MCP server in `medusa-mcp/` gives agents a guarded Admin API
toolset (products/variants, orders/fulfillment, inventory, customers,
categories/collections, promotions, price lists, and a `medusa_request` escape
hatch for plugin routes). It is installed in `.mcp.json` (Claude Code) and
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
  product embeds); the bare `/pages` path redirects to `/shop` in middleware.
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
  `src/components/ClientHead.tsx` keep head tags in sync on server renders and
  client navigations.

## Testing and audits

```bash
bun run test:run        # 2 Vitest projects: client/jsdom and server/node
bun run typecheck       # tsrs --noEmit --fast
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

- **Web app**: Cloudflare Worker `acwrest` serving `acw.rest` and
  `www.acw.rest` (www 308-redirects to the apex in `src/middleware.ts`). Deploy
  with `bun run deploy`, which builds and applies the Worker plus the secrets
  in `.env.production.json`. Worker secrets are declared in
  `cloudflare.config.ts`; Cloudflare DNS keeps the Resend/mail records while the
  Worker owns the custom domains.
- **Shop backend**: Medusa runs on Fly app `acw-medusa` at `https://a.acw.rest`
  (`medusa/fly.toml`, `medusa/Dockerfile`), backed by its own Neon database and
  Upstash Redis. `a.acw.rest` is protected by Cloudflare Access (account-member
  allow policy plus a service-token policy for the Worker), and the Worker sends
  `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` on every Medusa request.
  See `medusa/README.md` for Fly secrets and deploy steps.
- **Studio**: assets-only Worker `acw-studio` at `https://s.acw.rest`, behind
  the same Cloudflare Access application as `a.acw.rest`.
- **Observability**: Sentry browser + Worker + Medusa instrumentation, with
  optional source maps via `SENTRY_AUTH_TOKEN`. The production Sentry org and
  project for source-map uploads are set in `vite.config.ts`; the Medusa
  service derives its project from `SENTRY_DSN`.
- **Rate limiting**: the `acw.rest` zone ruleset allows 200 requests per 10s per
  IP+colo; a single page load fetches ~24 assets, so avoid lowering it below
  that.

## Self-hosting notes

The MIT license lets you reuse and adapt this code, but it is built around
`acw.rest`'s live accounts. Before deploying your own copy, replace the
site-specific values and use your own credentials:

- **Domains**: `acw.rest` / `www.acw.rest` in `cloudflare.config.ts`,
  `src/middleware.ts`, `src/lib/auth.ts` (`trustedOrigins`),
  `studio/sanity.config.ts`, and email/CORS defaults in env templates.
- **Sanity project**: `dsjkd3nk` / `production` in `src/server/sanity.ts`,
  `studio/sanity.config.ts`, `studio/sanity.cli.ts`, and the defaults in
  `medusa/src/lib/sanity-sync.ts` / `medusa/.env.template`.
- **Sentry**: `org`/`project` in the source-map plugin config in `vite.config.ts`
  (Medusa gets its project from `SENTRY_DSN`).
- **Stripe**: default Payment Method Configuration id in
  `medusa/medusa-config.ts` / `medusa/.env.template`.
- **Secrets and accounts**: create your own Cloudflare Worker and Access app,
  Neon databases, Better Auth Infrastructure app, Turnstile widget, Resend
  domain, Upstash Redis, Sentry projects, Sanity dataset, and Stripe account.
  Never reuse the production credentials or `.env.production.json`.

## Contributing, security, and license

- Contributions are welcome under [CONTRIBUTING.md](./CONTRIBUTING.md).
- Please report vulnerabilities privately per [SECURITY.md](./SECURITY.md), not
  in a public issue.
- Community expectations are in [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Source is available under the [MIT License](./LICENSE).
