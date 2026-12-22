import { z } from "zod";
import {
  defined,
  DESTRUCTIVE,
  limitSchema,
  offsetSchema,
  optionalBoundary,
  RO,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const GROUP_RULE = "customer.groups.id";

function shapePriceList(priceList: any, prices?: any[]) {
  return {
    id: priceList.id,
    title: priceList.title,
    description: priceList.description || undefined,
    type: priceList.type,
    status: priceList.status,
    starts_at: priceList.starts_at ?? undefined,
    ends_at: priceList.ends_at ?? undefined,
    customer_group_ids: priceList.rules?.[GROUP_RULE],
    other_rules: priceList.rules
      ? Object.fromEntries(Object.entries(priceList.rules).filter(([key]) => key !== GROUP_RULE))
      : undefined,
    prices: prices?.map((price) => ({
      id: price.id,
      variant_id: price.variant_id,
      currency: price.currency_code,
      amount: price.amount,
      min_quantity: price.min_quantity ?? undefined,
    })),
  };
}

export function registerPricingTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm, variantIdBySku } = ctx;

  async function loadPrices(id: string): Promise<any[]> {
    const prices = (await medusa.listAll(`/admin/price-lists/${id}/prices`, "prices", {}, 5000)).items;
    // The prices endpoint nests the variant under price_set.
    return prices.map((price: any) => ({ ...price, variant_id: price.variant_id ?? price.price_set?.variant?.id }));
  }

  tool(
    "list_price_lists",
    {
      title: "List price lists",
      description:
        "Price lists – sales (temporary discounted prices) and overrides (e.g. B2B prices for a customer group). " +
        "With price_list_id returns that list including all its prices.",
      inputSchema: {
        price_list_id: z.string().optional(),
        q: z.string().optional(),
        status: z.array(z.enum(["active", "draft"])).optional(),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) => {
      if (args.price_list_id) {
        const [priceList, prices] = await Promise.all([
          medusa.get(`/admin/price-lists/${args.price_list_id}`).then((res) => res.price_list),
          loadPrices(args.price_list_id),
        ]);
        return shapePriceList(priceList, prices);
      }
      const res = await medusa.get("/admin/price-lists", {
        q: args.q,
        status: args.status,
        order: "-created_at",
        limit: args.limit,
        offset: args.offset,
      });
      return {
        count: res.count,
        offset: res.offset,
        price_lists: (res.price_lists ?? []).map((priceList: any) => shapePriceList(priceList)),
      };
    },
  );

  if (cfg.readOnly) return;

  tool(
    "save_price_list",
    {
      title: "Create or update price list",
      description:
        "Without price_list_id creates a price list (title required); with price_list_id updates it. " +
        "'set_prices' adds or changes the price of a variant in a currency; 'remove_variants' drops variants from the list. " +
        "type 'sale' shows the original price struck through, 'override' simply replaces it. Plain dates use the configured timezone.",
      inputSchema: {
        price_list_id: z.string().optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        type: z.enum(["sale", "override"]).optional().describe("Default for new lists: sale"),
        status: z.enum(["active", "draft"]).optional().describe("Default for new lists: active"),
        starts_at: z.string().nullable().optional().describe("E.g. 2026-11-27; null removes"),
        ends_at: z.string().nullable().optional().describe("Inclusive, e.g. 2026-11-30; null removes"),
        customer_group_ids: z
          .array(z.string())
          .nullable()
          .optional()
          .describe("Only for these customer groups; [] or null = everyone"),
        set_prices: z
          .array(
            z.object({
              variant_id: z.string().optional(),
              sku: z.string().optional(),
              currency_code: z.string().length(3),
              amount: z.number().nonnegative().describe("Major units"),
            }),
          )
          .optional(),
        remove_variants: z.array(z.string()).optional().describe("Variant IDs whose prices are removed from the list"),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const wanted = [];
      for (const price of args.set_prices ?? []) {
        const variantId = price.variant_id ?? (price.sku ? await variantIdBySku(price.sku) : undefined);
        if (!variantId) throw new Error("Each price needs variant_id or sku.");
        wanted.push({ variant_id: variantId, currency_code: price.currency_code.toLowerCase(), amount: price.amount });
      }
      const header = defined({
        title: args.title,
        description: args.description,
        type: args.type,
        status: args.status,
        starts_at: optionalBoundary(args.starts_at, false, cfg.timezone),
        ends_at: optionalBoundary(args.ends_at, true, cfg.timezone),
        rules:
          args.customer_group_ids === undefined
            ? undefined
            : { [GROUP_RULE]: args.customer_group_ids ?? [] },
      });

      let id = args.price_list_id;
      let created = false;
      if (!id) {
        if (!args.title) throw new Error("title is required to create a price list.");
        const priceList = (
          await medusa.post("/admin/price-lists", {
            description: "",
            type: "sale",
            status: "active",
            ...header,
            prices: wanted,
          })
        ).price_list;
        id = priceList.id as string;
        created = true;
      } else {
        if (Object.keys(header).length) await medusa.post(`/admin/price-lists/${id}`, header);
        if (wanted.length || args.remove_variants?.length) {
          const existing = await loadPrices(id);
          const base = existing.filter((price) => !price.min_quantity);
          const create: any[] = [];
          const update: any[] = [];
          for (const price of wanted) {
            const hit = base.find(
              (candidate) =>
                candidate.variant_id === price.variant_id && candidate.currency_code === price.currency_code,
            );
            if (hit) update.push({ id: hit.id, ...price });
            else create.push(price);
          }
          const remove = existing
            .filter((price) => args.remove_variants?.includes(price.variant_id))
            .map((price) => price.id);
          await medusa.post(`/admin/price-lists/${id}/prices/batch`, { create, update, delete: remove });
        } else if (!Object.keys(header).length) {
          throw new Error("Nothing to update.");
        }
      }
      const [priceList, prices] = await Promise.all([
        medusa.get(`/admin/price-lists/${id}`).then((res) => res.price_list),
        loadPrices(id),
      ]);
      return { ok: true, created, price_list: shapePriceList(priceList, prices) };
    },
  );

  tool(
    "delete_price_list",
    {
      title: "Delete price list",
      description: "DELETES a price list – its prices stop applying immediately. Confirm with the user first.",
      inputSchema: { price_list_id: z.string() },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const priceList = (await medusa.get(`/admin/price-lists/${args.price_list_id}`)).price_list;
      await confirm(extra, `Delete price list "${priceList.title}"? Its prices stop applying immediately.`);
      await medusa.delete(`/admin/price-lists/${args.price_list_id}`);
      return { ok: true, deleted: args.price_list_id };
    },
  );
}
