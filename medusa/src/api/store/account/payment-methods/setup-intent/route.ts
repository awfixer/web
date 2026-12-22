import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";

import { getAccountCustomer } from "../../../../../lib/account-customer";
import {
  ensureAccountHolder,
  holderContextData,
  PAYMENT_PROVIDER_ID,
  paymentProviderEnabled,
} from "../../../../../lib/account-payments";
import type { StoreAccountRequest } from "../../../../../lib/account-utils";
import {
  CustomerIdSchema,
  PaymentMethodSetupSchema,
  parseAccountSchema,
} from "../../schemas";

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const body = req.validatedBody as unknown as Record<string, unknown>;
  const { customerId, payment_method_type } = parseAccountSchema(
    PaymentMethodSetupSchema,
    body,
  );

  if (!(await paymentProviderEnabled(req.scope))) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Payment methods are not configured yet.",
    );
  }

  const customer = await getAccountCustomer(
    req.scope,
    customerId,
    req.validatedBody.email,
  );
  const { accountHolder } = await ensureAccountHolder(req.scope, customer);
  const paymentService = req.scope.resolve(Modules.PAYMENT);
  const setup = await paymentService.createPaymentMethods({
    provider_id: PAYMENT_PROVIDER_ID,
    data: {
      usage: "off_session",
      payment_method_types: [payment_method_type],
    },
    context: holderContextData(accountHolder),
  });
  const clientSecret = (setup?.data as { client_secret?: unknown } | null)
    ?.client_secret;
  if (typeof clientSecret !== "string" || !clientSecret) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Stripe did not return a setup client secret.",
    );
  }
  res.json({ client_secret: clientSecret });
}
