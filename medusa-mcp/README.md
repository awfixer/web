# acw Medusa MCP

Local [Model Context Protocol](https://modelcontextprotocol.io) server for managing the `acw-medusa` backend through its Medusa v2 Admin API. It runs over **stdio** on your machine (no deployed MCP service), lives in this repo, and reads credentials from a gitignored `.env` or the process environment.

The server is already wired into both project configs:

- `.mcp.json` (Claude Code project scope): starts `bun run ${CLAUDE_PROJECT_DIR:-.}/medusa-mcp/src/index.ts`
- `opencode.json` (`mcp.servers.medusa`): starts `bun run src/index.ts` with `cwd: "medusa-mcp"`

Neither config contains secrets, so both can be committed.

## Setup

```bash
cd medusa-mcp
bun install
cp .env.example .env
```

Create a **secret** API key (`sk_…`) in Medusa Admin → **Settings → Developer → Secret API Keys** (local admin: <http://localhost:9000/app>, production: <https://a.acw.rest/app>), then fill in `medusa-mcp/.env`:

```dotenv
MEDUSA_BACKEND_URL=http://localhost:9000
MEDUSA_API_KEY=sk_...
```

For the production backend (`https://a.acw.rest`) also set the Cloudflare Access service token used by the `acw admin` application:

```dotenv
CF_ACCESS_CLIENT_ID=...
CF_ACCESS_CLIENT_SECRET=...
```

Some vendored plugin routes (`/admin/mpn/*` for notification templates and automations) only accept an admin user JWT, not a secret API key. To use those through `medusa_request`, also set an admin user in the gitignored `.env`:

```dotenv
MEDUSA_ADMIN_EMAIL=admin@acw.rest
MEDUSA_ADMIN_PASSWORD=...
```

When both admin credentials are set, the server logs in through `/auth/user/emailpass`, caches the short-lived Bearer JWT, refreshes it near expiry or after a 401, and uses it instead of the secret key (so `MEDUSA_API_KEY` becomes optional in that mode). Core tools work either way.

Use a dedicated admin user/API key if possible so it can be revoked independently. Publishable keys (`pk_…`) only work with the Store API and are rejected.

Verify connectivity:

```bash
cd medusa-mcp
bun run check   # prints safe config + first store from /admin/stores
bun test        # mock-Medusa tests
bun run typecheck
```

The server also starts when credentials are missing: tools return a clear configuration error instead of the MCP client losing the connection. After filling `.env` while an editor is already open, reload MCP servers (`/reload` in OpenCode, reconnect via `/mcp` in Claude Code) so the child process picks up the new environment. Check the connection in OpenCode with `opencode mcp list` (or `/mcps`) and in Claude Code with `/mcp` (approve the project `.mcp.json` server when prompted).

## Tools

`get_store_info` is always registered. Groups can be limited with `MEDUSA_MCP_TOOLSETS` (`orders,customers,products,catalog,inventory,pricing,promotions,subscriptions,store_credit,raw`; empty = all).

| Toolset | Read tools | Write tools (hidden when `MEDUSA_MCP_READ_ONLY=true`) |
| --- | --- | --- |
| store | `get_store_info` | — |
| orders | `list_orders`, `get_order` | `update_order`, `create_fulfillment`, `create_shipment`, `mark_delivered`, `complete_order`, `mark_order_paid`, `capture_payment`, `refund_payment`, `cancel_order` |
| products | `list_products`, `get_product` | `create_product`, `update_product`, `delete_product`, `create_variant`, `update_variant`, `set_variant_price`, `delete_variant` |
| catalog | `list_catalog` | `save_category`, `delete_category`, `save_collection`, `delete_collection` |
| inventory | `list_inventory` | `set_stock_level` |
| customers | `list_customers`, `get_customer`, `list_customer_groups` | `save_customer`, `save_customer_group`, `delete_customer_group` |
| promotions | `list_promotions` | `create_promotion`, `update_promotion`, `delete_promotion` |
| pricing | `list_price_lists` | `save_price_list`, `delete_price_list` |
| subscriptions | `list_subscriptions`, `get_subscription`, `list_plan_offers`, `get_plan_offer` | `pause_subscription`, `resume_subscription`, `cancel_subscription`, `schedule_subscription_plan_change`, `update_subscription_payment_method`, `save_plan_offer`, `toggle_plan_offer` |
| store_credit | `list_store_credit_accounts`, `get_store_credit_account`, `list_store_credit_transactions` | `save_store_credit_account`, `credit_store_credit_account`, `debit_store_credit_account` |
| raw | `medusa_request` (GET) | `medusa_request` (POST/DELETE) |

Notes:

- Amounts are in major currency units (Medusa v2 does not store minor units). Plain dates (`YYYY-MM-DD`) use `MEDUSA_MCP_TIMEZONE` (default `UTC`).
- Orders can be referenced by ID (`order_…`) or number (`1042`). Products accept an ID or handle.
- Destructive tools have MCP `destructiveHint` annotations and ask for confirmation through MCP elicitation when the client supports forms. `MEDUSA_MCP_CONFIRM_DESTRUCTIVE=false` disables the extra prompt; the client's own tool approval still applies.
- `medusa_request` reaches any `/admin/...` endpoint (with query objects serialized the Medusa way: `a[b][$gte]=…`, `a[]=…`) and covers features without dedicated tools such as returns, draft orders, order edits, tax rates, shipping options and the vendored plugin APIs. Writes to `/admin/api-keys`, `/admin/users` and `/admin/invites` are always blocked, and every write is confirmed.
- Every write call is logged to stderr as `[audit] {...}`; set `MEDUSA_MCP_AUDIT_LOG=audit.log` (relative to `medusa-mcp/`) to also append JSON lines to a file.
- In read-only mode write tools are not registered, `medusa_request` exposes GET only, and the server announces this in its instructions.

### Plugin routes in this backend

This repo registers vendored Reorder, notification-email and automation plugins. Dedicated tools cover subscriptions, plan offers and store-credit accounts (`medusa_request` reaches the rest):

- **Subscriptions (Reorder):** dedicated tools wrap `/admin/subscriptions` (list/get, pause, resume, cancel, schedule plan change, update payment method), `/admin/subscription-offers` (list/get, create/update via `save_plan_offer`, toggle), and `/admin/store-credit-accounts` (list/get/transactions, create, credit, debit). Use `medusa_request` for `GET /admin/renewals`, `/admin/dunning`, `/admin/cancellations`, `/admin/subscription-settings`, `/admin/subscription-analytics/...`, and other plugin actions such as `/update-shipping-address`.
- **Notification emails:** `GET /admin/mpn/templates`, `/admin/mpn/templates/types`, `/admin/mpn/notifications`, `/admin/mpn/events`, `/admin/mpn/available-templates`; `POST /admin/mpn/render-template`. These routes require admin JWT auth (`MEDUSA_ADMIN_EMAIL` + `MEDUSA_ADMIN_PASSWORD`).
- **Automations:** `/admin/mpn/automations`, `/admin/mpn/automations/available-events`, `/available-triggers`, `/available-actions`, `/actions`, `/rules`. Also require admin JWT auth.

Product writes automatically trigger the existing Medusa → Sanity product sync subscribers; no separate MCP sync call is needed.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `MEDUSA_BACKEND_URL` | `http://localhost:9000` | Medusa backend origin |
| `MEDUSA_API_KEY` | — | Secret Admin API key (`sk_…`); required unless admin credentials are set |
| `MEDUSA_ADMIN_EMAIL` / `MEDUSA_ADMIN_PASSWORD` | — | Optional admin user login; when both are set the client uses a cached/refreshed Bearer JWT (needed for `/admin/mpn/*` plugin routes) |
| `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` | — | Cloudflare Access service-token headers (needed for `https://a.acw.rest`) |
| `MEDUSA_MCP_READ_ONLY` | `false` | Hide write tools; allow GET only in `medusa_request` |
| `MEDUSA_MCP_RAW_API` | `true` | Register `medusa_request` |
| `MEDUSA_MCP_CONFIRM_DESTRUCTIVE` | `true` | Ask via MCP elicitation before destructive actions |
| `MEDUSA_MCP_TOOLSETS` | all | Comma-separated tool groups to register |
| `MEDUSA_MCP_AUDIT_LOG` | — | Optional JSONL audit log path |
| `MEDUSA_MCP_TIMEOUT_MS` | `20000` | Per-request timeout (1s–120s) |
| `MEDUSA_MCP_TIMEZONE` | `UTC` | Timezone for plain dates in filters/validity |
| `MEDUSA_MCP_ENV_FILE` | `medusa-mcp/.env` | Alternative env file path |

Process environment variables take precedence over the gitignored `medusa-mcp/.env`. Never commit `.env`.

## Design & credits

Tool shapes and client/error-handling patterns were adapted from [trhonpavel/medusa-mcp](https://github.com/trhonpavel/medusa-mcp) (MIT), with ideas from [minimalart/mcp-medusa](https://github.com/minimalart/mcp-medusa) and [SGFGOV/medusa-mcp](https://github.com/SGFGOV/medusa-mcp). See `THIRD_PARTY_NOTICES.md` for the upstream license notice.
