import { appendFile } from "node:fs/promises";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ShapeOutput, ZodRawShapeCompat } from "@modelcontextprotocol/sdk/server/zod-compat.js";
import type {
  CallToolResult,
  ServerNotification,
  ServerRequest,
  ToolAnnotations,
} from "@modelcontextprotocol/sdk/types.js";
import { MedusaClient, MedusaError, SAFE_ID } from "../medusa.js";
import type { MedusaConfig } from "../config.js";

export type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;

/** Thrown when the user declines a confirmation; reported as a canceled action, not as an error. */
export class Declined extends Error {}

// ---------- results ----------

const MAX_OUTPUT = 80_000;

/** Nulls carry no information for the model – dropping them saves tokens on Medusa objects. */
const dropNulls = (_key: string, value: unknown) => (value === null ? undefined : value);

const TRUNCATION_NOTE =
  "output truncated – narrow the filter or lower the limit";

/** serialized length of a value, nulls dropped, same as ok() writes it */
const measure = (value: unknown) => (JSON.stringify(value, dropNulls) ?? "null").length;

/**
 * Fits an oversized payload by dropping trailing items from the largest
 * top-level array (lists are the usual offender). Truncating the string after
 * JSON.stringify would emit unparseable text, so the cut happens on the data.
 * A payload with no top-level array (e.g. one object with a huge string) is
 * returned unshrunk; ok() then ships the marker without the data.
 */
function shrinkToFit(data: unknown, budget: number): { value: unknown; dropped: number } {
  if (measure(data) <= budget) return { value: data, dropped: 0 };

  const rootArray = Array.isArray(data) ? data : null;
  const holder =
    rootArray === null && data && typeof data === "object"
      ? (Object.entries(data as Record<string, unknown>)
          .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]) && entry[1].length > 0)
          .sort((a, b) => b[1].length - a[1].length)[0] ?? null)
      : null;
  const items: unknown[] | null = rootArray ?? (holder ? holder[1] : null);
  if (!items || items.length === 0) return { value: data, dropped: 0 };

  const serialized = (keep: number): string => {
    if (rootArray) return JSON.stringify(items.slice(0, keep), dropNulls) ?? "null";
    return (
      JSON.stringify(
        { ...(data as Record<string, unknown>), [holder![0]]: items.slice(0, keep) },
        dropNulls,
      ) ?? "null"
    );
  };

  // Binary search the keep-count; keep ≥ 1 so one item always ships.
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (serialized(mid).length <= budget) low = mid;
    else high = mid - 1;
  }
  if (low === 0) return { value: data, dropped: items.length };
  const value = rootArray
    ? items.slice(0, low)
    : { ...(data as Record<string, unknown>), [holder![0]]: items.slice(0, low) };
  return { value, dropped: items.length - low };
}

export function ok(data: unknown, structured = false): CallToolResult {
  let value: unknown = data;
  let truncated = false;
  let text = JSON.stringify(data, dropNulls) ?? "null";
  if (text.length > MAX_OUTPUT) {
    const shrunk = shrinkToFit(data, MAX_OUTPUT - 220);
    value = shrunk.value;
    truncated = shrunk.dropped > 0;
    text = JSON.stringify(
      truncated
        ? { truncated: true, dropped: shrunk.dropped, note: TRUNCATION_NOTE, data: value }
        : { truncated: true, note: TRUNCATION_NOTE },
      dropNulls,
    );
  }
  const result: CallToolResult = { content: [{ type: "text", text }] };
  if (structured && data && typeof data === "object" && !Array.isArray(data)) {
    result.structuredContent = JSON.parse(JSON.stringify(value, dropNulls));
  }
  return result;
}

export function errorMessage(error: unknown): string {
  return error instanceof MedusaError
    ? `${error.message}${error.body && typeof error.body === "object" ? `\n${JSON.stringify(error.body)}` : ""}`
    : error instanceof Error
      ? error.message
      : String(error);
}

export function fail(error: unknown): CallToolResult {
  return { content: [{ type: "text", text: `Error: ${errorMessage(error)}` }], isError: true };
}

/** Drops undefined values so only the fields the caller set are sent to Medusa. */
export function defined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)) as Partial<T>;
}

export const money = (amount: unknown, currency?: string) =>
  `${Number(amount ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${(currency ?? "").toUpperCase()}`.trim();

export const round2 = (value: number) => Math.round(value * 100) / 100;

// ---------- dates ----------

function tzOffsetMs(tz: string, instant: number): number {
  const at = Math.floor(instant / 1000) * 1000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - at;
}

/** "2026-09-01" in a timezone -> UTC ISO of the start (or end) of that day. Full ISO timestamps pass through. */
export function zonedBoundary(input: string, tz: string, endOfDay: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!match) {
    const date = new Date(input);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${input}`);
    return date.toISOString();
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const naive = endOfDay ? Date.UTC(year, month, day, 23, 59, 59, 999) : Date.UTC(year, month, day, 0, 0, 0, 0);
  const offset = tzOffsetMs(tz, naive);
  return new Date(naive - offset).toISOString();
}

export function dateFilter(from: string | undefined, to: string | undefined, tz: string) {
  if (!from && !to) return undefined;
  const filter: Record<string, string> = {};
  if (from) filter.$gte = zonedBoundary(from, tz, false);
  if (to) filter.$lte = zonedBoundary(to, tz, true);
  return filter;
}

/** Optional start/end timestamp: plain dates are the start (or end) of that day in the store timezone. */
export function optionalBoundary(input: string | null | undefined, endOfDay: boolean, tz: string) {
  if (input === undefined) return undefined;
  if (input === null || input === "") return null;
  return zonedBoundary(input, tz, endOfDay);
}

// ---------- orders ----------

export function summarizeOrder(order: any) {
  const name = [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(" ") || undefined;
  return {
    id: order.id,
    display_id: order.display_id,
    created_at: order.created_at,
    status: order.status,
    payment_status: order.payment_status,
    fulfillment_status: order.fulfillment_status,
    email: order.email,
    customer: name,
    total: order.total,
    currency: order.currency_code,
    items: Array.isArray(order.items) ? order.items.reduce((sum: number, item: any) => sum + Number(item.quantity ?? 0), 0) : undefined,
    ship_to: order.shipping_address
      ? [order.shipping_address.city, order.shipping_address.country_code?.toUpperCase()].filter(Boolean).join(", ")
      : undefined,
  };
}

export const ORDER_LIST_FIELDS =
  "id,display_id,status,payment_status,fulfillment_status,email,total,currency_code,created_at," +
  "customer.first_name,customer.last_name,shipping_address.city,shipping_address.country_code,items.quantity";

export const PAYMENT_STATUSES = [
  "not_paid",
  "awaiting",
  "authorized",
  "partially_authorized",
  "captured",
  "partially_captured",
  "partially_refunded",
  "refunded",
  "canceled",
  "requires_action",
] as const;

export const FULFILLMENT_STATUSES = [
  "not_fulfilled",
  "partially_fulfilled",
  "fulfilled",
  "partially_shipped",
  "shipped",
  "partially_delivered",
  "delivered",
  "canceled",
] as const;

// ---------- shared schemas ----------

export const limitSchema = z.number().int().min(1).max(200).default(20).describe("Number of records (max 200)");
export const offsetSchema = z.number().int().min(0).default(0).describe("Records to skip (pagination)");
export const metadataSchema = z
  .record(z.string(), z.any())
  .optional()
  .describe("Merged into existing metadata; an empty string deletes a key");
export const idList = (what: string) => z.array(z.string()).optional().describe(what);

export const addressSchema = z
  .object({
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    company: z.string().optional(),
    address_1: z.string().optional(),
    address_2: z.string().optional(),
    city: z.string().optional(),
    postal_code: z.string().optional(),
    province: z.string().optional(),
    country_code: z.string().optional().describe("ISO 3166-1 alpha-2, lowercase, e.g. cz"),
    phone: z.string().optional(),
  })
  .describe("Postal address");

export const priceSchema = z.object({
  currency_code: z.string().length(3).describe("E.g. eur, usd"),
  amount: z.number().nonnegative().describe("Major units, e.g. 49.99"),
});

export function normalizePrices(prices: { currency_code: string; amount: number }[] = []) {
  return prices.map((price) => ({ currency_code: price.currency_code.toLowerCase(), amount: price.amount }));
}

// ---------- annotations ----------

export const RO = { readOnlyHint: true, openWorldHint: false } as const;
/** Creates something new; repeating the call creates another one. */
export const CREATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;
/** Sets fields to given values; repeating the call changes nothing. */
export const UPDATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
/** Deletes, cancels or moves money. */
export const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const;

// ---------- shared context ----------

type ToolConfig<S extends ZodRawShapeCompat> = {
  title: string;
  description: string;
  inputSchema: S;
  annotations: ToolAnnotations;
  _meta?: Record<string, unknown>;
  /** Whether a call changes data and belongs in the audit log; defaults to "not readOnlyHint". */
  isWrite?: (args: ShapeOutput<S>) => boolean;
};

export function createContext(server: McpServer, medusa: MedusaClient, cfg: MedusaConfig) {
  function clientLabel(extra: Extra): string {
    const info = extra.authInfo;
    if (!info) return "stdio";
    const name = info.extra?.clientName;
    return typeof name === "string" && name ? `${name} (${info.clientId})` : info.clientId;
  }

  /** One line per write call on stderr, and in MEDUSA_MCP_AUDIT_LOG when set. */
  function audit(extra: Extra, tool: string, args: unknown, outcome: Record<string, unknown>) {
    let argText = JSON.stringify(args) ?? "";
    if (argText.length > 2000) argText = argText.slice(0, 2000) + "…";
    const line = JSON.stringify({ at: new Date().toISOString(), tool, client: clientLabel(extra), ...outcome, args: argText });
    console.error(`[audit] ${line}`);
    if (cfg.auditLog) {
      appendFile(cfg.auditLog, line + "\n").catch((error) =>
        console.error(`[medusa-mcp] cannot write MEDUSA_MCP_AUDIT_LOG: ${error?.message ?? error}`),
      );
    }
  }

  /** Registers a tool: errors become isError results, writes are audited, user cancellations are reported as such. */
  function tool<S extends ZodRawShapeCompat>(
    name: string,
    config: ToolConfig<S>,
    handler: (args: ShapeOutput<S>, extra: Extra) => Promise<unknown>,
  ) {
    const { isWrite, ...definition } = config;
    const writes = (args: ShapeOutput<S>) => (isWrite ? isWrite(args) : config.annotations.readOnlyHint !== true);
    const callback = async (args: ShapeOutput<S>, extra: Extra): Promise<CallToolResult> => {
      const started = Date.now();
      try {
        const data = await handler(args, extra);
        if (writes(args)) audit(extra, name, args, { ok: true, ms: Date.now() - started });
        return ok(data);
      } catch (error) {
        if (error instanceof Declined) {
          if (writes(args)) audit(extra, name, args, { ok: false, declined: true });
          return ok({ canceled: true, reason: error.message, note: "Nothing was changed. Do not retry unless the user asks again." });
        }
        if (writes(args)) audit(extra, name, args, { ok: false, error: errorMessage(error).slice(0, 300) });
        return fail(error);
      }
    };
    return server.registerTool(name, definition as any, callback as any);
  }

  /**
   * Asks the user to confirm a destructive action through MCP elicitation when the client supports it.
   * Clients without form elicitation still rely on their own tool approval UI.
   */
  async function confirm(extra: Extra, message: string): Promise<void> {
    if (!cfg.confirmDestructive) return;
    if (!server.server.getClientCapabilities()?.elicitation?.form) return;
    let result;
    try {
      result = await server.server.elicitInput(
        { mode: "form", message, requestedSchema: { type: "object", properties: {} } },
        { signal: extra.signal, relatedRequestId: extra.requestId, timeout: 10 * 60_000 },
      );
    } catch (error) {
      throw new Declined(`The confirmation was not answered (${errorMessage(error)}).`);
    }
    if (result.action !== "accept") {
      throw new Declined(
        result.action === "decline" ? "The user declined the confirmation." : "The user dismissed the confirmation.",
      );
    }
  }

  /** Resolves an order by ID (order_…) or by order number (display_id). */
  async function resolveOrderId(ref: string): Promise<string> {
    const value = ref.trim().replace(/^#/, "");
    if (value.startsWith("order_")) return requireSafeId(value);
    if (/^\d+$/.test(value)) {
      const res = await medusa.get("/admin/orders", { q: value, fields: "id,display_id", limit: 50 });
      const hit = (res.orders ?? []).find((order: any) => String(order.display_id) === value);
      if (hit) return requireSafeId(hit.id);
      throw new Error(`Order #${value} not found`);
    }
    return requireSafeId(value);
  }

  /** Guards every id interpolated into a URL path (see SAFE_ID). */
  function requireSafeId(value: string, label = "id"): string {
    if (!SAFE_ID.test(value)) {
      throw new Error(`Unsafe ${label}: ${JSON.stringify(value.slice(0, 60))}`);
    }
    return value;
  }

  async function getStockLocations() {
    const res = await medusa.cachedGet("/admin/stock-locations", { fields: "id,name,*address", limit: 100 });
    return (res.stock_locations ?? []) as any[];
  }

  /** The given location, or the store's only stock location. */
  async function resolveLocationId(locationId?: string): Promise<string> {
    if (locationId) return requireSafeId(locationId, "location_id");
    const locations = await getStockLocations();
    if (locations.length !== 1) {
      throw new Error(
        `Specify location_id – stock locations: ${locations.map((location) => `${location.name} (${location.id})`).join(", ") || "none"}`,
      );
    }
    return locations[0].id;
  }

  /** The given region, or the store's only region. */
  async function resolveRegionId(regionId?: string): Promise<string> {
    if (regionId) return regionId;
    const res = await medusa.cachedGet("/admin/regions", { fields: "id,name,currency_code", limit: 100 });
    const regions: any[] = res.regions ?? [];
    if (regions.length !== 1) {
      throw new Error(
        `Specify region_id – regions: ${regions.map((region) => `${region.name} ${region.currency_code?.toUpperCase()} (${region.id})`).join(", ") || "none"}`,
      );
    }
    return regions[0].id;
  }

  /** Looks up a variant by SKU. */
  async function variantIdBySku(sku: string): Promise<string> {
    const res = await medusa.get("/admin/product-variants", { q: sku, fields: "id,sku", limit: 50 });
    const hits = (res.variants ?? []).filter((variant: any) => variant.sku === sku);
    if (hits.length !== 1) throw new Error(`SKU ${sku}: found ${hits.length} variants, expected 1.`);
    return requireSafeId(hits[0].id);
  }

  /** Product tag values -> tag IDs, creating tags that do not exist yet. */
  async function resolveTagIds(values: string[]): Promise<{ id: string }[]> {
    if (!values.length) return [];
    const res = await medusa.get("/admin/product-tags", { value: values, fields: "id,value", limit: 200 });
    const byValue = new Map<string, string>((res.product_tags ?? []).map((tag: any) => [tag.value, tag.id]));
    const ids: { id: string }[] = [];
    for (const value of values) {
      let id = byValue.get(value);
      if (!id) id = (await medusa.post("/admin/product-tags", { value })).product_tag.id as string;
      ids.push({ id: requireSafeId(id) });
    }
    return ids;
  }

  return {
    server,
    medusa,
    cfg,
    tool,
    confirm,
    resolveOrderId,
    getStockLocations,
    resolveLocationId,
    resolveRegionId,
    variantIdBySku,
    resolveTagIds,
    requireSafeId,
  };
}

export type ToolContext = ReturnType<typeof createContext>;
