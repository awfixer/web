import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { changeAccountSubscriptionPlan } from "../../../../../../lib/account-subscriptions";
import type { StoreAccountRequest } from "../../../../../../lib/account-utils";
import { parseAccountSchema, SubscriptionPlanChangeSchema } from "../../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = parseAccountSchema(
    SubscriptionPlanChangeSchema,
    req.validatedBody,
  );
  const result = await changeAccountSubscriptionPlan(req.scope, {
    customerId: body.customerId,
    email: req.validatedBody.email,
    subscriptionId: req.params.id,
    tier: body.plan,
    funding: body.funding,
    paymentMethodId: body.payment_method_id ?? null,
  });
  res.json(result);
}
