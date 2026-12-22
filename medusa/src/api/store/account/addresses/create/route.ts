import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { createCustomerAddressesWorkflow } from "@medusajs/medusa/core-flows";

import { loadAddressesForCustomerIds } from "../../../../../lib/account-addresses";
import { getAccountCustomer } from "../../../../../lib/account-customer";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import {
  AddressFieldsSchema,
  CustomerIdSchema,
  parseAccountSchema,
} from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId } = parseAccountSchema(CustomerIdSchema, body);
  const input = parseAccountSchema(AddressFieldsSchema, body);
  await getAccountCustomer(req.scope, customerId, req.validatedBody.email);

  await createCustomerAddressesWorkflow(req.scope).run({
    input: {
      addresses: [{ customer_id: customerId, ...input }],
    },
  });

  const addresses = await loadAddressesForCustomerIds(req.scope, [customerId]);
  res.json({ addresses });
}
