import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SERVER_NAME, SERVER_VERSION, type MedusaConfig } from "./config.js";
import type { MedusaClient } from "./medusa.js";
import { registerTools } from "./tools/index.js";

function instructions(cfg: MedusaConfig): string {
  const enabled = cfg.toolsets ? [...cfg.toolsets].join(", ") : "all";
  return [
    "Tools for managing the acw.rest Medusa v2 backend through its Admin API.",
    "Start with get_store_info to learn the target, IDs, currencies, stock locations, shipping options and return/refund reasons.",
    "Amounts are in major currency units (49.99 = 49.99 in the currency). Plain dates (YYYY-MM-DD) are interpreted in the store timezone (" +
      cfg.timezone +
      "). Orders can be referenced by their number (e.g. 1042) or order_... ID; products by ID or handle.",
    "Ask the user for explicit confirmation before canceling, refunding, deleting or other destructive changes. Destructive tools also ask through MCP elicitation when the client supports it.",
    "Use medusa_request only when no dedicated tool fits. It only reaches /admin/ paths; writes to api-keys, users and invites are blocked. Use it for custom plugin routes available in this backend:",
    "- Subscriptions (Reorder): dedicated tools cover subscriptions (list/get, pause, resume, cancel, schedule plan change, update payment method), plan offers (list/get, save, toggle) and store credit accounts (list/get, transactions, create, credit, debit). Use medusa_request for renewals, dunning, cancellations, subscription settings and analytics: /admin/renewals, /admin/dunning, /admin/cancellations, /admin/subscription-settings, /admin/subscription-analytics/*.",
    "- Notification emails: /admin/mpn/templates, /admin/mpn/templates/types, /admin/mpn/notifications, /admin/mpn/events, /admin/mpn/available-templates, /admin/mpn/render-template.",
    "- Automations: /admin/mpn/automations, /admin/mpn/automations/available-events, /available-triggers, /available-actions, /actions, /rules.",
    cfg.adminEmail && cfg.adminPassword
      ? "This server authenticates with admin user credentials (Bearer JWT), so both core Admin API and /admin/mpn/* plugin routes work."
      : "This server authenticates with a secret API key. Some plugin routes (e.g. /admin/mpn/*) reject secret API keys and need MEDUSA_ADMIN_EMAIL + MEDUSA_ADMIN_PASSWORD in medusa-mcp/.env to enable admin JWT auth.",
    "Product changes are synced one-way to Sanity by product.* subscribers, so no separate sync tool is needed for normal edits. Stripe, Resend, Sanity and Redis are modules, not MCP tools.",
    cfg.readOnly
      ? "The server is in READ-ONLY mode: write tools are not registered and medusa_request allows GET only."
      : `Write tools are enabled. Enabled toolsets: ${enabled}.`,
    cfg.rawApi ? "" : "The generic medusa_request tool is disabled.",
    cfg.configError ? `Configuration problem: ${cfg.configError}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function createServer(medusa: MedusaClient, cfg: MedusaConfig): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: instructions(cfg) },
  );
  registerTools(server, medusa, cfg);
  return server;
}
