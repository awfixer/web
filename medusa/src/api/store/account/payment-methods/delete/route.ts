import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";

import { getAccountCustomer } from "../../../../../lib/account-customer";
import {
  assertPaymentMethodOwned,
  buildPaymentMethodsResponse,
  linkedAccountHolder,
  PAYMENT_PROVIDER_ID,
} from "../../../../../lib/account-payments";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import {
  parseAccountSchema,
  PaymentMethodActionSchema,
} from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId, payment_method_id: paymentMethodId } =
    parseAccountSchema(PaymentMethodActionSchema, body);
  const customer = await getAccountCustomer(
    req.scope,
    customerId,
    req.validatedBody.email,
  );
  const holder = linkedAccountHolder(customer);
  if (!holder) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Payment method was not found on this account.",
    );
  }

  await assertPaymentMethodOwned(req.scope, holder, paymentMethodId);
  const paymentService = req.scope.resolve(Modules.PAYMENT);
  await paymentService.deletePaymentMethods({
    id: paymentMethodId,
    provider_id: PAYMENT_PROVIDER_ID,
  });
  res.json(await buildPaymentMethodsResponse(req.scope, customer));
}
