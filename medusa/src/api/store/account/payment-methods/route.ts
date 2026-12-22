import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { getAccountCustomer } from "../../../../lib/account-customer";
import {
  buildPaymentMethodsResponse,
  paymentProviderEnabled,
} from "../../../../lib/account-payments";
import type { StoreAccountRequest } from "../../../../lib/account-utils";
import { CustomerIdSchema, parseAccountSchema } from "../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId } = parseAccountSchema(CustomerIdSchema, body);

  if (!(await paymentProviderEnabled(req.scope))) {
    res.json({ enabled: false, payment_methods: [] });
    return;
  }

  const customer = await getAccountCustomer(
    req.scope,
    customerId,
    req.validatedBody.email,
  );
  res.json(await buildPaymentMethodsResponse(req.scope, customer));
}
