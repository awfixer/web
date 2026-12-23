import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { checkoutSubscription } from "../../../../../lib/account-subscriptions";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import { parseAccountSchema, SubscriptionCheckoutSchema } from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = parseAccountSchema(
    SubscriptionCheckoutSchema,
    req.validatedBody,
  );
  const result = await checkoutSubscription(req.scope, {
    customerId: body.customerId,
    email: req.validatedBody.email,
    tier: body.plan,
    funding: body.funding,
    paymentMethodId: body.payment_method_id ?? null,
  });
  res.status(201).json(result);
}
