import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import type { StoreAccountRequest } from "../../../../lib/account-utils";
import {
  resolveAccountCustomerIds,
  toIsoString,
  toNumber,
} from "../../../../lib/account-utils";

interface GiftCardRow {
  id: string;
  status: string;
  code: string;
  value: unknown;
  currency_code: string;
  expires_at: unknown;
  note: string | null;
  created_at: unknown;
  updated_at: unknown;
}

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const { email } = req.validatedBody;
  const customerIds = await resolveAccountCustomerIds(req.scope, email);
  if (!customerIds.length) {
    res.json({ gift_cards: [] });
    return;
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id"],
    filters: { customer_id: customerIds, is_draft_order: false },
    pagination: { take: 200, order: { created_at: "DESC" } },
  });
  const orderIds = ((orders as Array<{ id: string }> | undefined) ?? []).map(
    (order) => order.id,
  );
  if (!orderIds.length) {
    res.json({ gift_cards: [] });
    return;
  }

  const { data } = await query.graph({
    entity: "gift_cards",
    fields: [
      "id",
      "status",
      "code",
      "value",
      "currency_code",
      "expires_at",
      "note",
      "created_at",
      "updated_at",
    ],
    filters: { reference: "order", reference_id: orderIds },
    pagination: { take: 100, order: { created_at: "DESC" } },
  });

  res.json({
    gift_cards: ((data as GiftCardRow[] | undefined) ?? []).map((giftCard) => ({
      id: giftCard.id,
      status: giftCard.status,
      code: giftCard.code,
      value: toNumber(giftCard.value),
      currency_code: giftCard.currency_code,
      expires_at: toIsoString(giftCard.expires_at),
      note: giftCard.note ?? null,
      created_at: toIsoString(giftCard.created_at),
      updated_at: toIsoString(giftCard.updated_at),
    })),
  });
}
