import { z } from "zod";
import { type ToolContext } from "./helpers.js";

/** Writes here could mint credentials or accounts, so they stay out of reach of the generic tool. */
const BLOCKED_WRITE_PREFIXES = ["/admin/api-keys", "/admin/users", "/admin/invites"];

export function registerRawTool(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm } = ctx;
  if (!cfg.rawApi) return;

  const methods = cfg.readOnly ? (["GET"] as const) : (["GET", "POST", "DELETE"] as const);

  tool(
    "medusa_request",
    {
      title: "Medusa Admin API request",
      description:
        "Calls any Medusa v2 Admin API endpoint directly – for anything the other tools do not cover " +
        "(e.g. /admin/returns, /admin/draft-orders, /admin/order-edits, /admin/tax-rates, /admin/subscriptions, /admin/mpn/...). " +
        "Prefer the dedicated tools when one fits. Amounts are in major units. " +
        "Use 'fields' in the query to choose fields: '+field' adds to the defaults, '*relation' expands a relation. " +
        (cfg.readOnly
          ? "Read-only mode: only GET is allowed."
          : "POST creates or updates, DELETE deletes – confirm changes with the user first. " +
            "Writes to api-keys, users and invites are blocked."),
      inputSchema: {
        method: z.enum(methods).default("GET"),
        path: z.string().describe("Path starting with /admin/, e.g. /admin/subscriptions"),
        query: z.record(z.string(), z.any()).optional().describe("Query parameters; nested objects become a[b]=c"),
        body: z.record(z.string(), z.any()).optional().describe("JSON body for POST"),
      },
      annotations: cfg.readOnly
        ? { readOnlyHint: true, openWorldHint: false }
        : // GETs are read-only, writes are confirmed per call below — the
          // static annotation must not mark pure reads as destructive.
          { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      isWrite: (args) => args.method !== "GET",
    },
    async (args, extra) => {
      // Collapse duplicate slashes so "/admin//api-keys" can't dodge the
      // blocked-prefix check below.
      const path = args.path.trim().replace(/\/{2,}/g, "/");
      if (!/^\/admin\/[A-Za-z0-9_\-./]*$/.test(path) || path.split("/").some((segment) => segment === ".." || segment === ".")) {
        throw new Error(
          "path must start with /admin/ and contain only letters, digits, '-', '_', '.' and '/' (put parameters in 'query').",
        );
      }
      const method = args.method as "GET" | "POST" | "DELETE";
      if (method !== "GET" && cfg.readOnly) throw new Error("The server is in read-only mode.");
      if (method !== "GET" && BLOCKED_WRITE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
        throw new Error(`Writes to ${path} are blocked for safety – use the Medusa admin.`);
      }
      if (method === "GET" && args.body) throw new Error("GET requests have no body – use 'query'.");
      if (method !== "GET") {
        const body = args.body ? JSON.stringify(args.body) : "";
        await confirm(
          extra,
          `${method} ${path}${body ? ` with ${body.length > 300 ? body.slice(0, 300) + "…" : body}` : ""}?`,
        );
      }
      return medusa.request(method, path, {
        query: args.query,
        body: method === "POST" ? (args.body ?? {}) : undefined,
      });
    },
  );
}
