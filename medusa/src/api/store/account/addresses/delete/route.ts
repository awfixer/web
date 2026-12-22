import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { deleteCustomerAddressesWorkflow } from "@medusajs/medusa/core-flows";

import {
  assertAddressOwnedByCustomer,
  loadAddressesForCustomerIds,
} from "../../../../../lib/account-addresses";
import { getAccountCustomer } from "../../../../../lib/account-customer";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import {
  AddressDeleteSchema,
  CustomerIdSchema,
  parseAccountSchema,
} from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId } = parseAccountSchema(CustomerIdSchema, body);
  const { address_id: addressId } = parseAccountSchema(
    AddressDeleteSchema,
    body,
  );
  await getAccountCustomer(req.scope, customerId, req.validatedBody.email);
  await assertAddressOwnedByCustomer(req.scope, customerId, addressId);

  await deleteCustomerAddressesWorkflow(req.scope).run({
    input: { ids: [addressId] },
  });

  const addresses = await loadAddressesForCustomerIds(req.scope, [customerId]);
  res.json({ addresses });
}
