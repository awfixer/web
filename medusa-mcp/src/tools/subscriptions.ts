import { z } from "zod";
import {
  CREATE,
  defined,
  DESTRUCTIVE,
  limitSchema,
  offsetSchema,
  RO,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const interval = z.enum(["week", "month", "year"]);
const scope = z.enum(["product", "variant"]);
const discountType = z.enum(["percentage", "fixed"]);
const stackingPolicy = z.enum([
  "allowed",
  "disallow_all",
  "disallow_subscription_discounts",
]);
const status = z.enum(["active", "paused", "cancelled", "past_due"]);

const frequencySchema = z.object({
  interval,
  value: z.number().int().positive(),
});

const discountSchema = z.object({
  interval,
  frequency_value: z.number().int().positive(),
  type: discountType,
  value: z.number().positive(),
});

const dunningDiscountSchema = z
  .object({
    enabled: z.boolean(),
    percentage: z.number().int().min(1).max(99).nullable(),
  })
  .nullable();

const rulesSchema = z.object({
  minimum_cycles: z.number().int().positive().nullable(),
  trial_enabled: z.boolean(),
  trial_days: z.number().int().positive().nullable(),
  stacking_policy: stackingPolicy,
  dunning_discount: dunningDiscountSchema.optional(),
});

const metadataSchema = z.record(z.string(), z.any()).nullable().optional();

export function registerSubscriptionTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm, requireSafeId } = ctx;

  tool(
    "list_subscriptions",
    {
      title: "List subscriptions",
      description:
        "List Reorder subscriptions with customer, product, cadence, status, next renewal and counts.",
      inputSchema: {
        q: z.string().optional().describe("Search references, customer or product"),
        status: z.array(status).optional().describe("Filter by status (active, paused, cancelled, past_due)"),
        customer_id: z.string().optional(),
        product_id: z.string().optional(),
        variant_id: z.string().optional(),
        is_trial: z.boolean().optional(),
        skip_next_cycle: z.boolean().optional(),
        next_renewal_from: z.string().optional().describe("ISO datetime lower bound"),
        next_renewal_to: z.string().optional().describe("ISO datetime upper bound"),
        order: z.string().optional().describe("Sort field, e.g. created_at or -next_renewal_at"),
        direction: z.enum(["asc", "desc"]).optional(),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        "/admin/subscriptions",
        defined({
          q: args.q,
          status: args.status,
          customer_id: args.customer_id,
          product_id: args.product_id,
          variant_id: args.variant_id,
          is_trial: args.is_trial,
          skip_next_cycle: args.skip_next_cycle,
          next_renewal_from: args.next_renewal_from,
          next_renewal_to: args.next_renewal_to,
          order: args.order,
          direction: args.direction,
          limit: args.limit,
          offset: args.offset,
        }),
      ),
  );

  tool(
    "get_subscription",
    {
      title: "Get subscription",
      description:
        "Get a Reorder subscription in full: customer, product, cadence, lifecycle dates, scheduled change, payment context/recovery and discount.",
      inputSchema: { subscription_id: z.string().min(1).describe("Subscription ID (e.g. 01ABC… or sub_…)") },
      annotations: RO,
    },
    async (args) =>
      medusa.get(`/admin/subscriptions/${requireSafeId(args.subscription_id, "subscription_id")}`),
  );

  if (!cfg.readOnly) {
  tool(
    "pause_subscription",
    {
      title: "Pause subscription",
      description: "Pause a subscription so renewals stop until it is resumed.",
      inputSchema: {
        subscription_id: z.string().min(1),
        reason: z.string().trim().min(1).max(500).optional(),
        effective_at: z.string().datetime().optional(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = requireSafeId(args.subscription_id, "subscription_id");
      return medusa.post(
        `/admin/subscriptions/${id}/pause`,
        defined({ reason: args.reason, effective_at: args.effective_at }),
      );
    },
  );

  tool(
    "resume_subscription",
    {
      title: "Resume subscription",
      description: "Resume a paused subscription.",
      inputSchema: {
        subscription_id: z.string().min(1),
        resume_at: z.string().datetime().optional(),
        preserve_billing_anchor: z.boolean().optional(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = requireSafeId(args.subscription_id, "subscription_id");
      return medusa.post(
        `/admin/subscriptions/${id}/resume`,
        defined({
          resume_at: args.resume_at,
          preserve_billing_anchor: args.preserve_billing_anchor,
        }),
      );
    },
  );

  tool(
    "cancel_subscription",
    {
      title: "Cancel subscription",
      description: "Cancel a subscription immediately or at the end of the current cycle.",
      inputSchema: {
        subscription_id: z.string().min(1),
        reason: z.string().trim().min(1).max(500).optional(),
        effective_at: z.enum(["immediately", "end_of_cycle"]).optional(),
      },
      annotations: DESTRUCTIVE,
    },
    async (args, extra) => {
      const id = requireSafeId(args.subscription_id, "subscription_id");
      await confirm(
        extra,
        `Cancel subscription ${id} ${args.effective_at === "immediately" ? "immediately" : "at the end of the current cycle"}?`,
      );
      return medusa.post(
        `/admin/subscriptions/${id}/cancel`,
        defined({ reason: args.reason, effective_at: args.effective_at }),
      );
    },
  );

  tool(
    "schedule_subscription_plan_change",
    {
      title: "Schedule subscription plan change",
      description:
        "Schedule a variant/frequency change for a subscription using the active Plans & Offers configuration.",
      inputSchema: {
        subscription_id: z.string().min(1),
        variant_id: z.string().min(1),
        frequency_interval: interval,
        frequency_value: z.number().int().positive().default(1),
        effective_at: z.string().datetime().optional(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = requireSafeId(args.subscription_id, "subscription_id");
      const variantId = requireSafeId(args.variant_id, "variant_id");
      return medusa.post(
        `/admin/subscriptions/${id}/schedule-plan-change`,
        defined({
          variant_id: variantId,
          frequency_interval: args.frequency_interval,
          frequency_value: args.frequency_value,
          effective_at: args.effective_at,
        }),
      );
    },
  );

  tool(
    "update_subscription_payment_method",
    {
      title: "Update subscription payment method",
      description:
        "Point a subscription's renewals at a saved payment method (for example a Stripe card or a store-credit account).",
      inputSchema: {
        subscription_id: z.string().min(1),
        payment_method_id: z.string().min(1),
        provider_id: z.string().min(1).optional().describe("Defaults to the subscription's current provider"),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = requireSafeId(args.subscription_id, "subscription_id");
      return medusa.post(
        `/admin/subscriptions/${id}/payment-method`,
        defined({
          payment_method_id: args.payment_method_id,
          provider_id: args.provider_id,
        }),
      );
    },
  );

  }

  tool(
    "list_plan_offers",
    {
      title: "List subscription plan offers",
      description:
        "List Reorder Plans & Offers (subscription eligibility, allowed frequencies, discounts, trial and dunning rules).",
      inputSchema: {
        q: z.string().optional(),
        is_enabled: z.boolean().optional(),
        scope: scope.optional(),
        product_id: z.string().optional(),
        variant_id: z.string().optional(),
        frequency: interval.optional(),
        order: z.string().optional().describe("Sort field, e.g. name or -updated_at"),
        direction: z.enum(["asc", "desc"]).optional(),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        "/admin/subscription-offers",
        defined({
          q: args.q,
          is_enabled: args.is_enabled,
          scope: args.scope,
          product_id: args.product_id,
          variant_id: args.variant_id,
          frequency: args.frequency,
          order: args.order,
          direction: args.direction,
          limit: args.limit,
          offset: args.offset,
        }),
      ),
  );

  tool(
    "get_plan_offer",
    {
      title: "Get subscription plan offer",
      description: "Get one Reorder plan offer and its effective configuration.",
      inputSchema: { offer_id: z.string().min(1) },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        `/admin/subscription-offers/${requireSafeId(args.offer_id, "offer_id")}`,
      ),
  );

  if (!cfg.readOnly) {
  tool(
    "save_plan_offer",
    {
      title: "Create or update subscription plan offer",
      description:
        "Create a plan offer when offer_id is omitted, or update an existing one when offer_id is provided. Frequencies, discounts and rules follow the Reorder Admin API.",
      inputSchema: {
        offer_id: z.string().optional().describe("Omit to create; provide to update"),
        name: z.string().trim().min(1).max(255).optional(),
        scope: scope.optional().describe("Required when creating"),
        product_id: z.string().optional().describe("Required when creating"),
        variant_id: z.string().nullable().optional(),
        is_enabled: z.boolean().optional(),
        allowed_frequencies: z.array(frequencySchema).optional(),
        discounts: z.array(discountSchema).nullable().optional(),
        rules: rulesSchema.nullable().optional(),
        metadata: metadataSchema,
      },
      annotations: CREATE,
      isWrite: () => true,
    },
    async (args) => {
      if (args.offer_id) {
        const id = requireSafeId(args.offer_id, "offer_id");
        const body = defined({
          name: args.name,
          is_enabled: args.is_enabled,
          allowed_frequencies: args.allowed_frequencies,
          discounts: args.discounts,
          rules: args.rules,
          metadata: args.metadata,
        });
        if (!Object.keys(body).length) {
          throw new Error("Provide at least one field to update.");
        }
        return medusa.post(`/admin/subscription-offers/${id}`, body);
      }

      if (!args.name || !args.scope || !args.product_id) {
        throw new Error("Creating a plan offer requires name, scope, and product_id.");
      }
      if (!args.allowed_frequencies?.length) {
        throw new Error("Creating a plan offer requires at least one allowed frequency.");
      }
      const body = defined({
        name: args.name,
        scope: args.scope,
        product_id: args.product_id,
        variant_id: args.variant_id,
        is_enabled: args.is_enabled ?? true,
        allowed_frequencies: args.allowed_frequencies,
        discounts: args.discounts,
        rules: args.rules,
        metadata: args.metadata,
      });
      return medusa.post("/admin/subscription-offers", body);
    },
  );

  tool(
    "toggle_plan_offer",
    {
      title: "Enable or disable subscription plan offer",
      description: "Toggle a Reorder plan offer on or off.",
      inputSchema: {
        offer_id: z.string().min(1),
        is_enabled: z.boolean(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = requireSafeId(args.offer_id, "offer_id");
      return medusa.post(`/admin/subscription-offers/${id}/toggle`, {
        is_enabled: args.is_enabled,
      });
    },
  );
  }
}
