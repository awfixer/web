import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import type { StoreAccountRequest } from "../../../../lib/account-utils";
import {
  resolveAccountCustomerIds,
  toIsoString,
  toNumber,
} from "../../../../lib/account-utils";

interface OrderRow {
  id: string;
  display_id: number | string | null;
  created_at: unknown;
  status: string | null;
  payment_status?: string | null;
  fulfillment_status?: string | null;
  currency_code: string;
  total: unknown;
  subtotal: unknown;
  shipping_total: unknown;
  tax_total: unknown;
  discount_total: unknown;
  items?: Array<{
    title?: string | null;
    product_title?: string | null;
    variant_title?: string | null;
    subtitle?: string | null;
    quantity?: number | null;
    total?: unknown;
    unit_price?: unknown;
    thumbnail?: string | null;
  }> | null;
}

const DEFAULT_LIMIT = 10;

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const { email, limit = DEFAULT_LIMIT, offset = 0 } = req.validatedBody;
  const customerIds = await resolveAccountCustomerIds(req.scope, email);
  if (!customerIds.length) {
    res.json({ orders: [], count: 0, limit, offset });
    return;
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data: orders, metadata } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "created_at",
      "status",
      "payment_status",
      "fulfillment_status",
      "currency_code",
      "total",
      "subtotal",
      "shipping_total",
      "tax_total",
      "discount_total",
      "items.*",
    ],
    filters: {
      customer_id: customerIds,
      is_draft_order: false,
    },
    pagination: {
      skip: offset,
      take: limit,
      order: { created_at: "DESC" },
    },
  });

  res.json({
    orders: ((orders as OrderRow[] | undefined) ?? []).map((order) => ({
      id: order.id,
      display_id: order.display_id,
      created_at: toIsoString(order.created_at),
      status: order.status ?? "pending",
      payment_status: order.payment_status ?? null,
      fulfillment_status: order.fulfillment_status ?? null,
      currency_code: order.currency_code,
      total: toNumber(order.total),
      subtotal: toNumber(order.subtotal),
      shipping_total: toNumber(order.shipping_total),
      tax_total: toNumber(order.tax_total),
      discount_total: toNumber(order.discount_total),
      items: (order.items ?? []).map((item) => ({
        title: item.product_title ?? item.title ?? "Item",
        variant_title: item.variant_title ?? item.subtitle ?? null,
        quantity: item.quantity ?? 1,
        total: toNumber(item.total ?? item.unit_price),
        thumbnail: item.thumbnail ?? null,
      })),
    })),
    count: metadata?.count ?? 0,
    limit,
    offset,
  });
}
