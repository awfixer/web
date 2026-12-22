import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import type { StoreAccountRequest } from "../../../../lib/account-utils";
import {
  resolveAccountCustomerIds,
  toIsoString,
  toNumber,
} from "../../../../lib/account-utils";

interface SubscriptionRow {
  id: string;
  reference: string;
  status: string;
  created_at: unknown;
  next_renewal_at: unknown;
  frequency_interval: string;
  frequency_value: number;
  skip_next_cycle: boolean;
  is_trial: boolean;
  trial_ends_at: unknown;
  product_snapshot?: {
    product_title?: string | null;
    variant_title?: string | null;
    thumbnail?: string | null;
  } | null;
  pricing_snapshot?: {
    unit_price?: unknown;
    currency_code?: string | null;
  } | null;
}

function frequencyLabel(interval: string, value: number): string {
  const unit =
    interval === "week" ? "week" : interval === "month" ? "month" : "year";
  return value === 1 ? `Every ${unit}` : `Every ${value} ${unit}s`;
}

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const { email } = req.validatedBody;
  const customerIds = await resolveAccountCustomerIds(req.scope, email);
  if (!customerIds.length) {
    res.json({ subscriptions: [] });
    return;
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "subscription",
    fields: [
      "id",
      "reference",
      "status",
      "created_at",
      "next_renewal_at",
      "frequency_interval",
      "frequency_value",
      "skip_next_cycle",
      "is_trial",
      "trial_ends_at",
      "product_snapshot",
      "pricing_snapshot",
    ],
    filters: { customer_id: customerIds },
    pagination: { take: 50, order: { created_at: "DESC" } },
  });

  res.json({
    subscriptions: ((data as SubscriptionRow[] | undefined) ?? []).map(
      (subscription) => ({
        id: subscription.id,
        reference: subscription.reference,
        status: subscription.status,
        created_at: toIsoString(subscription.created_at),
        product_title: subscription.product_snapshot?.product_title ?? null,
        variant_title: subscription.product_snapshot?.variant_title ?? null,
        thumbnail: subscription.product_snapshot?.thumbnail ?? null,
        frequency_interval: subscription.frequency_interval,
        frequency_value: subscription.frequency_value,
        frequency_label: frequencyLabel(
          subscription.frequency_interval,
          subscription.frequency_value,
        ),
        next_renewal_at: toIsoString(subscription.next_renewal_at),
        skip_next_cycle: Boolean(subscription.skip_next_cycle),
        is_trial: Boolean(subscription.is_trial),
        trial_ends_at: toIsoString(subscription.trial_ends_at),
        unit_price:
          subscription.pricing_snapshot?.unit_price === undefined ||
          subscription.pricing_snapshot?.unit_price === null
            ? null
            : toNumber(subscription.pricing_snapshot.unit_price),
        currency_code: subscription.pricing_snapshot?.currency_code ?? null,
      }),
    ),
  });
}
