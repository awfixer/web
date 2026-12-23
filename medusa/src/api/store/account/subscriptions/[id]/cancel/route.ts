import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { cancelAccountSubscription } from "../../../../../../lib/account-subscriptions";
import type { StoreAccountRequest } from "../../../../../../lib/account-utils";
import { CustomerIdSchema, parseAccountSchema } from "../../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const { customerId } = parseAccountSchema(CustomerIdSchema, req.validatedBody);
  const result = await cancelAccountSubscription(req.scope, {
    customerId,
    email: req.validatedBody.email,
    subscriptionId: req.params.id,
  });
  res.json(result);
}
