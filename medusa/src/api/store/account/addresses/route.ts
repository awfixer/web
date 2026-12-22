import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { loadAddressesForCustomerIds } from "../../../../lib/account-addresses";
import { getAccountCustomer } from "../../../../lib/account-customer";
import type { StoreAccountRequest } from "../../../../lib/account-utils";
import { resolveAccountCustomerIds } from "../../../../lib/account-utils";
import { CustomerIdSchema, parseAccountSchema } from "../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;

  if (body.customerId !== undefined) {
    const { customerId } = parseAccountSchema(CustomerIdSchema, body);
    await getAccountCustomer(req.scope, customerId, req.validatedBody.email);
    const addresses = await loadAddressesForCustomerIds(req.scope, [
      customerId,
    ]);
    res.json({ addresses });
    return;
  }

  // Backward-compatible read for older Workers: resolve by verified email.
  const customerIds = await resolveAccountCustomerIds(
    req.scope,
    req.validatedBody.email,
  );
  const addresses = await loadAddressesForCustomerIds(req.scope, customerIds);
  res.json({ addresses });
}
