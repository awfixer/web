import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { updateCustomerAddressesWorkflow } from "@medusajs/medusa/core-flows";

import {
  assertAddressOwnedByCustomer,
  loadAddressesForCustomerIds,
} from "../../../../../lib/account-addresses";
import { getAccountCustomer } from "../../../../../lib/account-customer";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import {
  AddressActionSchema,
  CustomerIdSchema,
  parseAccountSchema,
} from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId } = parseAccountSchema(CustomerIdSchema, body);
  const { address_id: addressId, ...update } = parseAccountSchema(
    AddressActionSchema,
    body,
  );
  await getAccountCustomer(req.scope, customerId, req.validatedBody.email);
  await assertAddressOwnedByCustomer(req.scope, customerId, addressId);

  await updateCustomerAddressesWorkflow(req.scope).run({
    input: {
      selector: { id: addressId, customer_id: customerId },
      update,
    },
  });

  const addresses = await loadAddressesForCustomerIds(req.scope, [customerId]);
  res.json({ addresses });
}
