import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { changeAccountSubscriptionFunding } from "../../../../../../lib/account-subscriptions";
import type { StoreAccountRequest } from "../../../../../../lib/account-utils";
import { parseAccountSchema, SubscriptionFundingChangeSchema } from "../../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = parseAccountSchema(
    SubscriptionFundingChangeSchema,
    req.validatedBody,
  );
  const result = await changeAccountSubscriptionFunding(req.scope, {
    customerId: body.customerId,
    email: req.validatedBody.email,
    subscriptionId: req.params.id,
    funding: body.funding,
    paymentMethodId: body.payment_method_id ?? null,
  });
  res.json(result);
}
