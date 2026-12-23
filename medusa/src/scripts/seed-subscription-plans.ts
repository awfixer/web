/**
 * Creates the Base ($5/month), Pro ($25/month), and Max ($100/month)
 * membership products and their Reorder monthly plan offers.
 *
 * Idempotent: existing products are left in place (status is published if
 * needed) and an existing plan offer is never overwritten, so later edits in
 * Medusa Admin survive re-runs. Safe to run on every deploy.
 *
 *   bun run seed:subscriptions
 */
import type { ExecArgs } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  ProductStatus,
} from "@medusajs/framework/utils";
import {
  createProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows";
import { createOrUpsertPlanOfferWorkflow } from "@reorderjs/reorder/workflows";

import { SUBSCRIPTION_TIERS } from "../lib/subscription-plans";
import enableStoreCreditPayment from "../migration-scripts/enable-store-credit-payment-provider";

type ExistingProduct = {
  id: string;
  handle?: string | null;
  status?: string | null;
  metadata?: Record<string, unknown> | null;
  variants?: Array<{
    id: string;
    prices?: Array<{ currency_code?: string | null }> | null;
  }> | null;
};

type ExistingOffer = {
  id: string;
  scope?: string | null;
  product_id?: string | null;
};

export async function seedSubscriptionPlans(container: ExecArgs["container"]) {
  // Exported for the migration-script wrapper, which passes the container
  // directly instead of Medusa exec's `{ container }` argument.
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);

  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id", "supported_currencies.currency_code"],
    pagination: { take: 1 },
  });
  const store = stores[0] as
    | {
        id: string;
        default_sales_channel_id?: string | null;
        supported_currencies?: Array<{ currency_code?: string | null }> | null;
      }
    | undefined;

  if (!store) {
    logger.warn(
      "subscription-plans: no store found yet; skipping product seed.",
    );
    return;
  }

  let salesChannelId = store.default_sales_channel_id ?? null;
  if (!salesChannelId) {
    const { data: channels } = await query.graph({
      entity: "sales_channel",
      fields: ["id"],
      pagination: { take: 1 },
    });
    salesChannelId = (channels[0] as { id?: string } | undefined)?.id ?? null;
  }
  if (!salesChannelId) {
    logger.warn(
      "subscription-plans: no sales channel found; skipping product seed.",
    );
    return;
  }

  const supportedCurrencies = Array.from(
    new Set(
      (store.supported_currencies ?? [])
        .map((entry) => entry?.currency_code?.toLowerCase())
        .filter((code): code is string => Boolean(code)),
    ),
  );
  const currencyCodes = supportedCurrencies.length
    ? supportedCurrencies
    : ["usd"];

  for (const plan of SUBSCRIPTION_TIERS) {
    // One price row per supported store currency, using the same tier amount.
    // Medusa prices are region-currency specific, so a EUR region needs a EUR
    // price for the product to be purchasable even though the plan is "$5" in
    // the USD store.
    const prices = currencyCodes.map((currency_code) => ({
      amount: plan.price,
      currency_code,
    }));
    const { data: existingProducts } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "handle",
        "status",
        "metadata",
        "variants.id",
        "variants.prices.currency_code",
      ],
      filters: { handle: plan.handle },
      pagination: { take: 1 },
    });
    let product = (existingProducts[0] as ExistingProduct | undefined) ?? null;

    if (!product) {
      const { result } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: plan.title,
              handle: plan.handle,
              subtitle: "Membership",
              description: plan.description,
              status: ProductStatus.PUBLISHED,
              metadata: {
                subscription_plan: true,
                subscription_tier: plan.tier,
                features: [],
              },
              sales_channels: [{ id: salesChannelId }],
              options: [
                {
                  title: "Billing",
                  values: ["Monthly"],
                },
              ],
              // No shipping profile and no managed inventory: these are
              // digital memberships, so cart line items require no shipping.
              variants: [
                {
                  title: "Monthly",
                  sku: `SUB-${plan.tier.toUpperCase()}`,
                  options: { Billing: "Monthly" },
                  manage_inventory: false,
                  allow_backorder: false,
                  prices,
                },
              ],
            },
          ] as never,
        },
      });
      product = result[0] as unknown as ExistingProduct;
      logger.info(
        `subscription-plans: created ${plan.title} (${plan.price} ${currencyCodes.map((code) => code.toUpperCase()).join("/")} per month).`,
      );
    } else {
      const existingCurrencies = new Set(
        (product.variants?.[0]?.prices ?? [])
          .map((entry) => entry?.currency_code?.toLowerCase())
          .filter((code): code is string => Boolean(code)),
      );
      const missingCurrency = currencyCodes.some(
        (code) => !existingCurrencies.has(code),
      );
      const needsPublish = product.status !== ProductStatus.PUBLISHED;
      const variant = product.variants?.[0];
      if (missingCurrency || needsPublish) {
        await updateProductsWorkflow(container).run({
          input: {
            selector: { id: product.id },
            update: {
              ...(needsPublish ? { status: ProductStatus.PUBLISHED } : {}),
              ...(missingCurrency && variant
                ? { variants: [{ id: variant.id, prices }] }
                : {}),
            },
          },
        });
        logger.info(
          `subscription-plans: updated ${plan.title} (${[
            needsPublish ? "published" : null,
            missingCurrency ? "added missing currency prices" : null,
          ]
            .filter(Boolean)
            .join(", ")}).`,
        );
      }
    }

    if (!product?.id) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `subscription-plans: could not resolve the ${plan.title} product.`,
      );
    }

    const { data: existingOffers } = await query.graph({
      entity: "plan_offer",
      fields: ["id", "scope", "product_id"],
      filters: {
        scope: "product",
        product_id: product.id,
      },
      pagination: { take: 1 },
    });
    if ((existingOffers as ExistingOffer[]).length > 0) {
      continue;
    }

    await createOrUpsertPlanOfferWorkflow(container).run({
      input: {
        name: `${plan.title} monthly`,
        scope: "product",
        product_id: product.id,
        is_enabled: true,
        allowed_frequencies: [{ interval: "month", value: 1 }],
        discounts: [],
        rules: {
          minimum_cycles: 1,
          trial_enabled: false,
          trial_days: null,
          stacking_policy: "allowed",
          dunning_discount: null,
        },
        metadata: {
          subscription_plan: true,
          subscription_tier: plan.tier,
        },
      },
    });
    logger.info(`subscription-plans: enabled monthly offer for ${plan.title}.`);
  }

  // Also make sure the store-credit provider is selectable on every region.
  await enableStoreCreditPayment({ container });
}

export default async function seedSubscriptionPlansExec({
  container,
}: ExecArgs) {
  await seedSubscriptionPlans(container);
}
