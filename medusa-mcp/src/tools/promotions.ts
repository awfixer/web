import { z } from "zod";
import {
  CREATE,
  defined,
  DESTRUCTIVE,
  limitSchema,
  offsetSchema,
  optionalBoundary,
  RO,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const PROMO_FIELDS = "*application_method,*application_method.target_rules,*rules,*campaign";
const TARGETS = { order: "order", items: "items", shipping: "shipping_methods" } as const;

const ruleSchema = z.object({
  attribute: z.string().describe("E.g. customer.groups.id, region.id, shipping_address.country_code, sales_channel_id"),
  operator: z.enum(["in", "eq", "ne", "gt", "gte", "lt", "lte"]).default("in"),
  values: z.array(z.string()).min(1),
});

function shapePromotion(promotion: any) {
  const method = promotion.application_method ?? {};
  const rules = (list: any[] | undefined) =>
    list?.length
      ? list.map((rule: any) => ({
          attribute: rule.attribute,
          operator: rule.operator,
          values: (rule.values ?? []).map((value: any) => value.value ?? value),
        }))
      : undefined;
  return {
    id: promotion.id,
    code: promotion.code,
    status: promotion.status,
    automatic: promotion.is_automatic,
    type: promotion.type,
    discount:
      method.type === "percentage"
        ? `${method.value} %`
        : method.value !== undefined
          ? `${method.value} ${method.currency_code?.toUpperCase() ?? ""}`.trim()
          : undefined,
    applies_to: method.target_type,
    allocation: method.allocation,
    max_quantity: method.max_quantity ?? undefined,
    usage_limit: promotion.limit ?? undefined,
    used: promotion.used ?? undefined,
    starts_at: promotion.campaign?.starts_at ?? undefined,
    ends_at: promotion.campaign?.ends_at ?? undefined,
    campaign: promotion.campaign ? { id: promotion.campaign.id, name: promotion.campaign.name } : undefined,
    conditions: rules(promotion.rules),
    target_conditions: rules(method.target_rules),
    created_at: promotion.created_at,
  };
}

export function registerPromotionTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm } = ctx;

  async function resolvePromotion(ref: { promotion_id?: string; code?: string }) {
    if (ref.promotion_id) {
      return (await medusa.get(`/admin/promotions/${ref.promotion_id}`, { fields: PROMO_FIELDS })).promotion;
    }
    if (!ref.code) throw new Error("Provide promotion_id or code.");
    const res = await medusa.get("/admin/promotions", { code: ref.code, fields: PROMO_FIELDS, limit: 5 });
    const hit = (res.promotions ?? []).find(
      (promotion: any) => promotion.code.toLowerCase() === ref.code!.toLowerCase(),
    );
    if (!hit) throw new Error(`Promotion with code ${ref.code} not found.`);
    return hit;
  }

  tool(
    "list_promotions",
    {
      title: "List promotions",
      description: "Discount codes and automatic promotions with their value, conditions, usage and validity.",
      inputSchema: {
        q: z.string().optional().describe("Search in codes"),
        code: z.string().optional().describe("Exact code"),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) => {
      const res = await medusa.get("/admin/promotions", {
        fields: PROMO_FIELDS,
        q: args.q,
        code: args.code,
        order: "-created_at",
        limit: args.limit,
        offset: args.offset,
      });
      return { count: res.count, offset: res.offset, promotions: (res.promotions ?? []).map(shapePromotion) };
    },
  );

  if (cfg.readOnly) return;

  tool(
    "create_promotion",
    {
      title: "Create promotion",
      description:
        "Creates a discount code (or an automatic promotion): percentage or fixed amount off the order, specific products, or shipping. " +
        "Free shipping = applies_to 'shipping', percentage 100. Restricting to products/categories/collections makes it apply to those items only. " +
        "Plain dates are interpreted in the configured timezone.",
      inputSchema: {
        code: z.string().describe("The code customers enter, e.g. AUTUMN20"),
        discount_type: z.enum(["percentage", "fixed"]),
        value: z.number().positive().describe("Percent (20 = 20 %) or amount in major units"),
        currency_code: z.string().length(3).optional().describe("Required for a fixed amount, e.g. eur"),
        applies_to: z
          .enum(["order", "items", "shipping"])
          .optional()
          .describe("Defaults to 'items' when restricted to products/categories/collections, otherwise 'order'"),
        product_ids: z.array(z.string()).optional(),
        category_ids: z.array(z.string()).optional(),
        collection_ids: z.array(z.string()).optional(),
        customer_group_ids: z.array(z.string()).optional().describe("Only for customers in these groups"),
        extra_rules: z.array(ruleSchema).optional().describe("Advanced eligibility conditions"),
        allocation: z
          .enum(["each", "across"])
          .optional()
          .describe("'across' (default) splits the discount over the eligible items; 'each' applies it to every unit up to max_quantity"),
        max_quantity: z.number().int().positive().optional().describe("Required with allocation 'each'"),
        is_automatic: z.boolean().default(false).describe("Applies without entering the code"),
        status: z.enum(["active", "draft", "inactive"]).default("active"),
        usage_limit: z.number().int().positive().optional().describe("Total number of uses (not for automatic promotions)"),
        starts_at: z.string().optional().describe("E.g. 2026-11-01"),
        ends_at: z.string().optional().describe("Inclusive, e.g. 2026-11-30"),
      },
      annotations: CREATE,
    },
    async (args) => {
      if (args.discount_type === "fixed" && !args.currency_code) throw new Error("A fixed discount needs currency_code.");
      if (args.discount_type === "percentage" && args.value > 100) throw new Error("A percentage cannot exceed 100.");
      const targetRules = [
        args.product_ids?.length && { attribute: "items.product.id", operator: "in", values: args.product_ids },
        args.category_ids?.length && { attribute: "items.product.categories.id", operator: "in", values: args.category_ids },
        args.collection_ids?.length && { attribute: "items.product.collection_id", operator: "in", values: args.collection_ids },
      ].filter(Boolean) as any[];
      const appliesTo = args.applies_to ?? (targetRules.length ? "items" : "order");
      if (targetRules.length && appliesTo !== "items") {
        throw new Error("Product/category/collection restrictions need applies_to 'items'.");
      }
      const target = TARGETS[appliesTo];
      const allocation = args.allocation ?? "across";
      if (target === "order" && allocation !== "across") throw new Error("Order discounts use allocation 'across'.");
      if (allocation === "each" && !args.max_quantity) {
        throw new Error("allocation 'each' needs max_quantity – how many units of each item get the discount.");
      }
      if (allocation === "across" && args.max_quantity) throw new Error("max_quantity only works with allocation 'each'.");
      const rules = [
        ...(args.customer_group_ids?.length
          ? [{ attribute: "customer.groups.id", operator: "in", values: args.customer_group_ids }]
          : []),
        ...(args.extra_rules ?? []),
      ];
      const starts = optionalBoundary(args.starts_at, false, cfg.timezone);
      const ends = optionalBoundary(args.ends_at, true, cfg.timezone);
      const body = defined({
        code: args.code,
        type: "standard",
        status: args.status,
        is_automatic: args.is_automatic,
        limit: args.usage_limit,
        application_method: defined({
          type: args.discount_type,
          value: args.value,
          currency_code: args.currency_code?.toLowerCase(),
          target_type: target,
          allocation,
          max_quantity: args.max_quantity,
          target_rules: targetRules.length ? targetRules : undefined,
        }),
        rules: rules.length ? rules : undefined,
        campaign:
          starts || ends
            ? defined({
                name: args.code,
                campaign_identifier: `${args.code}-${Date.now()}`,
                starts_at: starts,
                ends_at: ends,
              })
            : undefined,
      });
      const promotion = (await medusa.post("/admin/promotions", body)).promotion;
      const full = (await medusa.get(`/admin/promotions/${promotion.id}`, { fields: PROMO_FIELDS })).promotion;
      return { ok: true, promotion: shapePromotion(full) };
    },
  );

  tool(
    "update_promotion",
    {
      title: "Update promotion",
      description:
        "Changes a promotion: activate/deactivate (status), rename the code, change the value, usage limit or validity dates. " +
        "Identify it by promotion_id or code.",
      inputSchema: {
        promotion_id: z.string().optional(),
        code: z.string().optional().describe("Current code, to find the promotion"),
        new_code: z.string().optional(),
        status: z.enum(["active", "draft", "inactive"]).optional(),
        value: z.number().positive().optional(),
        usage_limit: z.number().int().positive().nullable().optional().describe("null removes the limit"),
        starts_at: z.string().nullable().optional().describe("null removes the start date"),
        ends_at: z.string().nullable().optional().describe("null removes the end date"),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const promotion = await resolvePromotion(args);
      const before = shapePromotion(promotion);
      const starts = optionalBoundary(args.starts_at, false, cfg.timezone);
      const ends = optionalBoundary(args.ends_at, true, cfg.timezone);
      let campaignId: string | undefined;
      if (starts !== undefined || ends !== undefined) {
        const dates = defined({ starts_at: starts, ends_at: ends });
        if (promotion.campaign?.id) {
          await medusa.post(`/admin/campaigns/${promotion.campaign.id}`, dates);
        } else {
          campaignId = (
            await medusa.post("/admin/campaigns", {
              name: promotion.code,
              campaign_identifier: `${promotion.code}-${Date.now()}`,
              ...dates,
            })
          ).campaign.id;
        }
      }
      const body = defined({
        code: args.new_code,
        status: args.status,
        limit: args.usage_limit,
        campaign_id: campaignId,
        application_method: args.value !== undefined ? { value: args.value } : undefined,
      });
      if (Object.keys(body).length) await medusa.post(`/admin/promotions/${promotion.id}`, body);
      else if (starts === undefined && ends === undefined) throw new Error("Nothing to update.");
      const after = (await medusa.get(`/admin/promotions/${promotion.id}`, { fields: PROMO_FIELDS })).promotion;
      return { ok: true, before, after: shapePromotion(after) };
    },
  );

  tool(
    "delete_promotion",
    {
      title: "Delete promotion",
      description:
        "DELETES a promotion – the code stops working. To pause it, prefer update_promotion with status 'inactive'. Confirm with the user first. " +
        "A campaign created for its dates (named after the code) is deleted too.",
      inputSchema: { promotion_id: z.string().optional(), code: z.string().optional() },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const promotion = await resolvePromotion(args);
      await confirm(extra, `Delete promotion ${promotion.code}? The code stops working immediately.`);
      await medusa.delete(`/admin/promotions/${promotion.id}`);
      let campaignDeleted: string | undefined;
      if (promotion.campaign?.id && promotion.campaign.name === promotion.code) {
        const others = await medusa.get("/admin/promotions", {
          campaign_id: promotion.campaign.id,
          fields: "id",
          limit: 1,
        });
        if (!(others.promotions ?? []).length) {
          await medusa.delete(`/admin/campaigns/${promotion.campaign.id}`);
          campaignDeleted = promotion.campaign.id;
        }
      }
      return { ok: true, deleted: { id: promotion.id, code: promotion.code }, campaign_deleted: campaignDeleted };
    },
  );
}
