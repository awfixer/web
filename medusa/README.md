# acw Medusa backend

Medusa v2 (`2.25.0`) commerce backend for the acw shop. It runs on Node.js with
Postgres and Redis; it is a separate long-running service, not part of the
Cloudflare Worker.

## Local setup

From the repository root:

```bash
bun run medusa:up
cp medusa/.env.template medusa/.env
# Fill JWT_SECRET, COOKIE_SECRET, and AUTH_MFA_ENCRYPTION_KEY in medusa/.env
cd medusa
bun install
bun run db:migrate
bun run seed:subscriptions # Base/Pro/Max membership products + monthly plan offers
bun run seed:demo # optional extra demo products
bun run dev       # http://localhost:9000 (admin at /app)
```

The migration seed creates the store, Europe region, publishable API key,
shipping options, and four starter products. Get the publishable API key token
from the `api_key` table or the admin dashboard (**Settings → Publishable API
Keys**) and set `MEDUSA_PUBLISHABLE_KEY` in the root `.env` next to
`MEDUSA_BACKEND_URL=http://localhost:9000`.

## Storefront integration

The Solid storefront talks to Medusa only from the server (`src/lib/medusa.ts`)
using `@medusajs/js-sdk` and `@medusajs/types`. `GET /shop` lists products, and
`/cart` is account-gated through Better Auth:

- every cart server function checks the Better Auth session;
- the Medusa cart id lives in the `account_cart` table keyed by Better Auth user
  id and is never accepted from the client;
- a Medusa customer is created automatically for each Better Auth user on first
  cart use, using credentials derived from `MEDUSA_CUSTOMER_SECRET` — users only
  sign in to Better Auth.

Account dashboard reads/writes are signed endpoints under `/store/account`:

- `store-credit`, `orders`, `subscriptions`, `gift-cards` resolve all Medusa
  customers matching the verified Better Auth email case-insensitively.
- `subscriptions` returns the overview (Base/Pro/Max plans from Medusa + Reorder
  plan offers, current/past subscriptions with dunning state, store-credit
  balances and saved cards); `subscriptions/checkout` creates a monthly
  subscription paid by store credit or a saved card; `subscriptions/:id/pause`,
  `resume`, `cancel`, `plan`, `funding`, and `retry-payment` drive the Reorder
  workflows. Plan switches start the new plan now and cancel the previous
  subscription's renewals (no proration). Cards use the existing Stripe account
  holder; store credit uses the `pp_store_credit` provider.
- `addresses` (read/create/update/delete) uses the Worker-provisioned canonical
  customer id and Medusa's `createCustomerAddressesWorkflow` /
  `updateCustomerAddressesWorkflow` / `deleteCustomerAddressesWorkflow`; every
  update/delete verifies the address belongs to that customer. Default
  shipping/billing flags are handled by the core workflows.
- `payment-methods` (list/setup-intent/delete/default) uses the Payment module's
  Stripe provider account holder (`pp_stripe_stripe`) linked to the customer via
  `customer_account_holder`. `setup-intent` creates a card SetupIntent through
  `createPaymentMethods`; the browser confirms it with Stripe.js and the
  provider attaches the card to the Stripe customer. Deletes verify ownership
  against the account holder's live methods before detaching; set-default
  verifies ownership then updates the Stripe customer's
  `invoice_settings.default_payment_method` via the Stripe REST API.

All these endpoints use `medusa/src/api/store/account/middlewares.ts` to verify
the signed envelope (timestamp, path, account id, email) with
`ACCOUNT_API_SECRET`, then route-level zod validation in `schemas.ts`. The
Worker sends its publishable key and Cloudflare Access service-token headers
alongside the signature and provisions the canonical customer through
`provisionCustomerSdk` before address/payment calls.

## Integrations

- **Search**: the Search Module uses the built-in PostgreSQL provider and `src/search/product.ts` defines the `product` index (title, description, option values, category, labels, test items, and EUR/USD price fields). `src/api/middlewares.ts` exposes it via `configureStoreSearch` on `POST /store/search`; the storefront shop search widget calls this through the Worker.
- **Resend notifications**: `src/modules/resend` implements the Notification Module provider used for email, and `src/workflows/send-order-confirmation.ts` / `src/subscribers/order-placed.ts` send the `order-placed` template on `order.placed`. Store credit notices are automatic: `src/jobs/store-credit-notices.ts` runs every minute, finds new credit transactions on customer-owned store credit accounts, and runs `src/workflows/send-store-credit-notice.ts` with template `store-credit-notice` (amount, balance, note, and a `/account` link from `STOREFRONT_URL`). The notification module's idempotency key `store-credit-notice/<transaction_id>` prevents duplicate sends and retries failed ones; accounts without a customer email (gift cards) are skipped. `POST /admin/store-credit-accounts/:id/notify` sends the latest credit notice manually, and the admin widget in `src/admin/widgets/store-credit-notice.tsx` puts an “Email credit notice” button on Store Credit Account details. Configure `RESEND_API_KEY`, `EMAIL_FROM` (optional `RESEND_REPLY_TO`), `STOREFRONT_URL`, and `ACCOUNT_API_SECRET` locally in `medusa/.env` and on Fly as needed.
- **Saved payment methods**: `src/lib/account-payments.ts` and `src/api/store/account/payment-methods/*` link a Stripe account holder for the canonical customer, create card and Cash App Pay (`payment_method_type: "cashapp"`) SetupIntents, list/detach methods, and update the default method on the Stripe customer. Requires `STRIPE_API_KEY` (or `STRIPE_SECRET_KEY`) in Medusa and `VITE_STRIPE_PUBLISHABLE_KEY` in the Worker build; Stripe.js is loaded lazily only when the dashboard add-method form opens. Cash App Pay uses Stripe.js `confirmCashappSetup` with return URL `<dash-origin>/shop?payment_setup=cashapp` (read back at `src/routes/dash.shop.tsx`); it requires the account's US Cash App Pay capability. Parse the default method with the Stripe API key against `/v1/customers/:id` (`invoice_settings.default_payment_method`).
- **Subscription memberships and store-credit payments**: `src/scripts/seed-subscription-plans.ts` (`bun run seed:subscriptions`, wrapped by `src/migration-scripts/seed-subscription-plans.ts`) creates the published, non-shippable Base ($5/month), Pro ($25/month), and Max ($100/month) products with a price in every store currency (USD when supported) and one product-scoped Reorder monthly plan offer each, then enables the store-credit provider on every region. `src/modules/store-credit-payment` registers payment provider `pp_store_credit` (identifier `store_credit`) inside the payment module and settles against the loyalty plugin's `store_credit` ledger: authorization debits idempotently by `charge_key` (`cart:<id>` at checkout, `renewal:<cycle_id>` from Reorder), refunds/cancellations credit back, and the provider exposes a synthetic account holder and payment methods so subscriptions can renew from store credit or switch between credit and a saved Stripe card. If a renewal debit fails for insufficient credit, Reorder's dunning flow marks the subscription `past_due`; topping up and retrying (or switching funding and retrying) recovers it. `medusa/src/api/store/account/subscriptions/*` and `src/lib/account-subscriptions.ts` hold checkout and lifecycle logic. The payment module's `definition.dependencies` in `medusa-config.ts` include `store_credit`, `query`, and `locking` so the provider can resolve them from its cradle. Digital subscriptions rely on the Reorder patches documented in `medusa/plugins/README.md`.
- **Stripe payments**: when `STRIPE_API_KEY` (or `STRIPE_SECRET_KEY`) is set, `medusa-config.ts` registers `@medusajs/medusa/payment-stripe` with dynamic payment methods and the account-level Default Payment Method Configuration (`STRIPE_PAYMENT_METHOD_CONFIGURATION`, default `pmc_1TygbAIWyzmMy2KjCuFyh6H0`). That configuration has cards, Link, Apple/Google Pay, Klarna/Affirm/Amazon Pay, and Stripe Stablecoins & Crypto enabled. Webhook endpoint: `https://a.acw.rest/hooks/payment/stripe_stripe` with `payment_intent.amount_capturable_updated`, `payment_intent.succeeded`, `payment_intent.payment_failed`, and `payment_intent.partially_funded`. Set `STRIPE_API_KEY` and `STRIPE_WEBHOOK_SECRET` in `medusa/.env` and Fly secrets; `src/migration-scripts/enable-stripe-payment-provider.ts` adds `pp_stripe_stripe` to regions once the provider is registered.
- **Sanity product sync (one-way)**: Medusa is the source of truth for products; the Noise Sanity project (`dsjkd3nk` / `production`) receives a read-only product mirror used for product cards in blog posts. `src/lib/sanity-sync.ts` writes `product` documents with `_id` `medusa-product-<medusaId>` (title, handle, description, thumbnail, lowest variant USD price/currency, status, `isTestItem` from `metadata.test_item`, timestamps) via the Sanity Mutation API, and `src/subscribers/product-sanity-sync.ts` keeps them in sync on `product.created`, `product.updated`, and `product.deleted`. Set `SANITY_PROJECT_ID=dsjkd3nk`, `SANITY_DATASET=production`, and `SANITY_API_WRITE_TOKEN=<Sanity editor robot token>` in `medusa/.env` (see `.env.template`) and store `SANITY_API_WRITE_TOKEN` as a Fly secret. Backfill with `bun run sanity:sync` (runs the compiled `src/scripts/sync-products-to-sanity.ts` via `medusa exec`). If the token is unset, sync is skipped without failing product writes. `src/scripts/delete-all-products.ts` is a maintenance script that deletes every Medusa product while keeping categories, regions, and settings (`medusa exec ./src/scripts/delete-all-products.ts`).
- **Official plugins**: Medusa v2 ships three official plugins. `@medusajs/cloud` (Announcements in Admin Extensions) and `@medusajs/draft-order` (Orders → Drafts) are auto-registered by `defineConfig`, and `@medusajs/loyalty-plugin` (Gift Cards, Gift Card Products, and Store Credits in Admin Extensions, plus gift-card and store-credit checkout routes) is registered in `medusa-config.ts` and installed as a dependency. Run `bun run db:migrate` after install to create the loyalty tables; the Fly release command does this on deploy. Other Medusa integrations (Stripe, Resend, Search, Redis, Sanity) are modules/providers/subscribers, so they do not add entries under Admin → Extensions.
- **Vendored community plugins (Medusa 2.25.0 patches)**: `medusa/plugins/` contains MIT-licensed source snapshots of `@codee-sh/medusa-plugin-notification-emails` (1.1.0), `@codee-sh/medusa-plugin-automations` (1.0.11), and `@reorderjs/reorder` (1.2.0), patched for Medusa 2.25.0. See `medusa/plugins/README.md` for upstream commits, licenses, and patch notes. They are installed as `file:` dependencies in `medusa/package.json`, registered in `medusa-config.ts` (`plugins`), and built by `medusa/scripts/build-plugins.mjs` before `medusa build`, `medusa develop`, and `medusa db:migrate` (and in the Docker build, which copies `plugins` into the runtime stage). They add Admin Extensions **Notifications** (template renderer/builder, notification history), **Automations**, and **Subscriptions** (plans/offers, renewals, dunning, cancellations, analytics, activity log, settings), with migrations and store/admin API routes. Notification order-email subscribers stay off by default so they don't duplicate the existing Resend order-confirmation workflow. Automations email actions use the existing notification module; the Slack action/provider is enabled only when `SLACK_WEBHOOK_URL` is set (`ADMIN_URL` defaults to `https://a.acw.rest/app`).

## Testing

`medusa/jest.config.js` scopes the unit-test scripts: `bun run test:unit`
runs jest over `src/**/*.test.ts` (currently the account-envelope middleware
contract in `src/api/store/account/middlewares.test.ts`), while the
`test:integration:*` scripts keep matching nothing — they never had a config.
Unit tests type-check with the project tsconfig (`@types/jest` via a
triple-slash reference in the test file; `./node_modules/.bin/tsc --noEmit`
from `medusa/` must stay clean).

## Production

The production deployment is Fly app `acw-medusa` (`medusa/fly.toml` +
`medusa/Dockerfile`), with one Machine in `iad` and one in `sjc`, serving
`https://a.acw.rest`. The app uses the separate Neon database `medusa` in the
`acwrest` project and Upstash Redis (`acw-medusa`) through `REDIS_URL`; the
Redis-backed event bus, workflow engine, locking, and caching modules are
configured in `medusa/medusa-config.ts` when `REDIS_URL` is set.

Fly secrets: `DATABASE_URL`, `REDIS_URL` (`rediss://...`), `JWT_SECRET`,
`COOKIE_SECRET`, `AUTH_MFA_ENCRYPTION_KEY`, `BETTERSTACK_DSN`,
`BETTERSTACK_OTEL_TOKEN`, `RESEND_API_KEY`, `EMAIL_FROM`,
`SANITY_API_WRITE_TOKEN`, `ACCOUNT_API_SECRET` (same value as the Worker's
`.env.production.json`), and (when Stripe is enabled) `STRIPE_API_KEY` and
`STRIPE_WEBHOOK_SECRET`. `SANITY_PROJECT_ID` and `SANITY_DATASET` default to
`dsjkd3nk` / `production` in `src/lib/sanity-sync.ts`. Non-secret settings
(including `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS`, `STOREFRONT_URL`,
`BETTERSTACK_ENVIRONMENT`, `BETTERSTACK_OTEL_ENDPOINT`, and
`MEDUSA_FF_CACHING`) live in `fly.toml`. The release command runs
`./node_modules/.bin/medusa db:migrate`; the initial seed is idempotent and
skips once a store exists. Deploy from `medusa/` with:

```bash
fly deploy --local-only -a acw-medusa --config fly.toml
```

For the second region, clone the app Machine once (`fly machine clone <id>
--region sjc -a acw-medusa`) and keep two Machines running.

`medusa/src/lib/account-utils.ts` holds the shared number/timestamp normalisers
and customer-email resolver used by the account routes and notice workflow.

`a.acw.rest` is proxied through Cloudflare and guarded by a Cloudflare Access
self-hosted application: the allow policy uses the Cloudflare Account Member
selector for the acwrest Cloudflare account and the Cloudflare identity provider
(restricted to account members, no OneLogin), and a `non_identity` policy
allows the Worker's service token. The Worker sends
`CF-Access-Client-Id` and `CF-Access-Client-Secret` with every Medusa request
via SDK `globalHeaders`; set those plus `MEDUSA_BACKEND_URL`,
`MEDUSA_PUBLISHABLE_KEY`, `MEDUSA_CUSTOMER_SECRET`, and the Better Stack
settings in the root `.env.production.json` and run `bun run deploy`. The Medusa admin is at
`https://a.acw.rest/app` (Access login first). Seeded products have
`metadata.test_item = true`, which the storefront renders as a "Test item"
badge.

## Observability (Better Stack)

`medusa/instrumentation.ts` is loaded automatically by Medusa at startup. When
`BETTERSTACK_OTEL_ENDPOINT` and `BETTERSTACK_OTEL_TOKEN` are set it registers
OpenTelemetry tracing (HTTP, workflows, query, db, cache) exported to the
Better Stack OTLP source at `/v1/traces`. With `BETTERSTACK_DSN` set it
initializes `@sentry/node` (Sentry-compatible SDK) to report server faults to
Better Stack Error tracking; `beforeSend` redacts credentials and links errors
to the active OpenTelemetry trace.

`src/lib/betterstack.ts` buffers OTLP/JSON logs and OTLP/protobuf metrics (HTTP
request count/duration and server-error logs) and posts them to the same
Better Stack source at `/v1/logs` and `/v1/metrics`. `src/api/middlewares.ts` records the
HTTP middleware telemetry and captures non-client HTTP errors in Better Stack,
then delegates to Medusa's default error handler. Local secrets live in
`medusa/.env`; production secrets are Fly secrets (`BETTERSTACK_DSN`,
`BETTERSTACK_OTEL_TOKEN`), while non-secret values live in `fly.toml`.
