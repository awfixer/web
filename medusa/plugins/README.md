# Vendored Medusa plugins

These plugins are vendored source snapshots (with their MIT licenses and
copyright notices preserved) so they can be patched for the Medusa `2.25.0`
backend in this repo and shipped without relying on upstream releases.

| Directory | Package | Upstream | Snapshot | License |
| --- | --- | --- | --- | --- |
| `medusa-plugin-notification-emails` | `@codee-sh/medusa-plugin-notification-emails` | <https://github.com/codee-sh/medusa-plugin-notification-emails> | `a520039` (v1.1.0, 2026-10-16) | MIT (declared in package.json; LICENSE added here because the upstream repo was missing the file) |
| `medusa-plugin-automations` | `@codee-sh/medusa-plugin-automations` | <https://github.com/codee-sh/medusa-plugin-automations> | `5a3a9ca` (v1.0.11, 2026-02-26) | MIT (`LICENSE`) |
| `reorder` | `@reorderjs/reorder` | <https://github.com/reorder-js/reorder> | `91a5a40` (v1.2.0, 2026-12-17) | MIT (`LICENSE`) |

## Local build

`medusa/scripts/build-plugins.mjs` runs `medusa plugin:build` in each plugin
(in dependency order) and syncs `.medusa/server` and `package.json` into the
corresponding package under `medusa/node_modules`. It runs automatically from
`medusa`'s `build`, `dev`, and `db:migrate` scripts and in the Docker build.
The Docker image also copies `medusa/plugins` into the runtime stage so the
`file:` dependencies in `medusa/package.json` install with their compiled
server output.

## Patches applied for Medusa 2.25.0

### `medusa-plugin-notification-emails`

- Updated package metadata to Medusa `2.25.0` / `@medusajs/ui` `4.3.7` and
  added missing runtime dependencies (`@dnd-kit/sortable`, `@dnd-kit/utilities`,
  `date-fns`, `lodash`, `motion`, `zod`, `@medusajs/js-sdk`,
  `@uiw/react-json-view`). Updated the `awilix` dev dependency to `^14.0.2`,
  matching Medusa 2.25 (also added as a direct backend dependency because
  `@medusajs/caching` requires it as a peer).
- Added definite-assignment markers (`!`) to template-service properties that
  are set by subclasses, required by the newer TypeScript compiler baseline.
- `getTemplateStep` now accepts `allow_empty`; list endpoints for DB templates
  (`GET /admin/mpn/templates` and the per-type template list) pass it so an
  empty template table returns `[]` instead of `404`.
- Admin route cleanup: `/app/mpn` renders the Templates page directly, the
  Notifications history page is labeled "History", and redundant nested route
  menu entries (Templates, list, preview) are no longer added to the sidebar.
  All routes remain reachable.

### `medusa-plugin-automations`

- Updated package metadata to Medusa `2.25.0` / `@medusajs/ui` `4.3.7` and
  added missing runtime dependencies (`@medusajs/js-sdk`, `zod`,
  `@react-email/components`, `@uiw/react-json-view`, `motion`). Updated the
  `awilix` dev dependency to `^14.0.2`.
- Fixed Zod v4 `z.record` calls (`z.record(z.string(), z.any())`).
- Fixed strict property initialization on the Slack provider and unknown
  error handling in the automation action step.
- Slack action: derives the top-level fallback `text` from Slack Block Kit
  blocks returned by `medusa-plugin-notification-emails` 1.1.0 (which now
  returns only `blocks`).
- Implemented the `order.placed` subscriber to run the automation workflow
  (upstream only logged the event), renamed the handler so its subscriber id
  does not collide with the app's `order-placed-handler`, and removed two
  fully commented-out subscriber stubs that caused loader warnings.
- Admin route cleanup: `/app/notifications` now renders the Automations list
  directly and the duplicate "List of automations" menu entry is hidden while
  the `/app/notifications/automations` route remains reachable.

### `reorder`

- Updated package metadata and peer dependencies to Medusa `2.25.0` /
  `@medusajs/ui` `4.3.7` and declared runtime dependencies used by the admin
  code (`@hookform/resolvers`, `@medusajs/js-sdk`, `@tanstack/react-table`,
  `react-hook-form`, `zod`).
- Updated workflow compensation handlers to accept `T | undefined`, matching
  the Medusa `2.25.0` `CompensateFn<T>` signature.
- Added explicit return/entry types in `normalize-log-event.ts` for the newer
  TypeScript compiler baseline.
- Digital/no-shipping subscriptions: `validate-subscription-cart` treats a
  subscription line item with `requires_shipping: false` as non-shippable and
  stores an empty shipping address instead of failing; `process-renewal-cycle`
  omits the shipping address from renewal orders when it is empty.
- Subscription checkout accepts Stripe's expanded `payment_method` object
  (`{ id }`) as well as a plain string reference, so the selected saved card is
  recorded in the subscription payment context instead of falling back to the
  newest saved card.
- Renewal payment sessions include `charge_key: renewal:<cycle_id>`,
  `customer_id`, `currency_code`, `renewal_cycle_id` and `subscription_id` in
  their provider data, letting providers such as store credit charge a cycle
  at most once across dunning retries.
- `workflows/index.ts` also exports `createSubscriptionFromCartWorkflow` so the
  Medusa app's signed subscription checkout route can run the same flow as the
  Store API `/subscribe` route.
