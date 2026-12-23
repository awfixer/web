import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils";
import * as Sentry from "@sentry/node";

import type {
  AccountCustomerRow,
  AccountHolderRow,
} from "./account-customer";

export const PAYMENT_PROVIDER_ID = "pp_stripe_stripe";

interface StripePaymentMethodLike {
  type?: string;
  created?: number;
  card?: {
    brand?: string;
    last4?: string;
    exp_month?: number;
    exp_year?: number;
  };
  cashapp?: {
    cashtag?: string | null;
  };
  billing_details?: {
    name?: string | null;
  };
}

export interface AccountPaymentMethodPayload {
  id: string;
  type: string;
  brand: string;
  last4: string | null;
  exp_month: number | null;
  exp_year: number | null;
  holder_name: string | null;
  cashtag: string | null;
  is_default: boolean;
  created_at: string | null;
}

function stripeSecretKey(): string | undefined {
  return process.env.STRIPE_API_KEY || process.env.STRIPE_SECRET_KEY;
}

function stripeCustomerId(holder: AccountHolderRow): string {
  const data = holder.data ?? {};
  return typeof data.id === "string" && data.id
    ? data.id
    : holder.external_id;
}

function holderContext(holder: AccountHolderRow) {
  const customerId = stripeCustomerId(holder);
  return {
    account_holder: {
      data: {
        ...(holder.data ?? {}),
        id: customerId,
      },
    },
  };
}

export function linkedAccountHolder(
  customer: AccountCustomerRow,
): AccountHolderRow | null {
  return (
    (customer.account_holders ?? []).find(
      (holder) => holder.provider_id === PAYMENT_PROVIDER_ID,
    ) ?? null
  );
}

export async function buildPaymentMethodsResponse(
  container: MedusaContainer,
  customer: AccountCustomerRow,
): Promise<{
  enabled: boolean;
  payment_methods: AccountPaymentMethodPayload[];
}> {
  const holder = linkedAccountHolder(customer);
  return {
    enabled: true,
    payment_methods: holder
      ? await listPaymentMethodsPayload(container, holder)
      : [],
  };
}

export async function paymentProviderEnabled(
  container: MedusaContainer,
): Promise<boolean> {
  const paymentService = container.resolve(Modules.PAYMENT);
  const providers = await paymentService.listPaymentProviders({
    id: PAYMENT_PROVIDER_ID,
  });
  const provider = providers?.find(
    (entry: { id?: string; is_enabled?: boolean }) =>
      entry.id === PAYMENT_PROVIDER_ID,
  );
  return Boolean(provider && provider.is_enabled !== false);
}

export async function ensureAccountHolder(
  container: MedusaContainer,
  customer: AccountCustomerRow,
): Promise<{ customer: AccountCustomerRow; accountHolder: AccountHolderRow }> {
  const existing = linkedAccountHolder(customer);
  if (existing) {
    return { customer, accountHolder: existing };
  }

  const paymentService = container.resolve(Modules.PAYMENT);
  const billingAddress =
    customer.addresses?.find((address) => address.is_default_billing) ??
    customer.addresses?.[0];
  const accountHolder = await paymentService.createAccountHolder({
    provider_id: PAYMENT_PROVIDER_ID,
    context: {
      customer: {
        id: customer.id,
        email: customer.email ?? "",
        company_name: customer.company_name ?? null,
        first_name: customer.first_name ?? null,
        last_name: customer.last_name ?? null,
        phone: customer.phone ?? null,
        billing_address: billingAddress
          ? {
              company: billingAddress.company ?? null,
              phone: billingAddress.phone ?? null,
              address_1: billingAddress.address_1 ?? undefined,
              address_2: billingAddress.address_2 ?? null,
              city: billingAddress.city ?? null,
              country_code: billingAddress.country_code ?? undefined,
              province: billingAddress.province ?? null,
              postal_code: billingAddress.postal_code ?? null,
            }
          : null,
      },
    },
  });

  // Two concurrent setup calls can both pass the linkedAccountHolder check;
  // Medusa dedupes the Stripe customer, but both then try to create the
  // link. The loser re-reads the winner's holder instead of failing the
  // user's double-click.
  const link = container.resolve(ContainerRegistrationKeys.LINK);
  try {
    await link.create([
      {
        [Modules.CUSTOMER]: { customer_id: customer.id },
        [Modules.PAYMENT]: { account_holder_id: accountHolder.id },
      },
    ]);
  } catch (error) {
    const refreshed = await reloadAccountHolder(container, customer);
    if (!refreshed) throw error;
    return { customer, accountHolder: refreshed };
  }

  return { customer, accountHolder: accountHolder as AccountHolderRow };
}

/** Re-reads the customer with its payment account_holder link. */
async function reloadAccountHolder(
  container: MedusaContainer,
  customer: AccountCustomerRow,
): Promise<AccountHolderRow | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "account_holders.*"],
    filters: { id: customer.id },
  });
  const reloaded = (data as AccountCustomerRow[] | undefined)?.[0];
  return reloaded ? linkedAccountHolder(reloaded) : null;
}

async function fetchStripeDefaultPaymentMethod(
  stripeCustomer: string,
): Promise<string | null> {
  const apiKey = stripeSecretKey();
  if (!apiKey) return null;
  try {
    const response = await fetch(
      `https://api.stripe.com/v1/customers/${encodeURIComponent(stripeCustomer)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!response.ok) {
      // A lookup failure must not masquerade as "no default": methods would
      // all render is_default=false with no signal about why.
      const detail = await response.text().catch(() => "");
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Stripe customer lookup failed (${response.status}): ${detail.slice(0, 300)}`,
      );
    }
    const payload = (await response.json()) as {
      invoice_settings?: {
        default_payment_method?: string | { id?: string } | null;
      };
    };
    const value = payload.invoice_settings?.default_payment_method;
    if (typeof value === "string") return value;
    return typeof value?.id === "string" ? value.id : null;
  } catch (error) {
    if (error instanceof MedusaError) throw error;
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Stripe customer lookup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function setStripeDefaultPaymentMethod(
  stripeCustomer: string,
  paymentMethodId: string,
): Promise<void> {
  const apiKey = stripeSecretKey();
  if (!apiKey) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Stripe is not configured.",
    );
  }
  const response = await fetch(
    `https://api.stripe.com/v1/customers/${encodeURIComponent(stripeCustomer)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        "invoice_settings[default_payment_method]": paymentMethodId,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Stripe could not update the default payment method (${response.status}): ${detail.slice(0, 300)}`,
    );
  }
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function listPaymentMethodsPayload(
  container: MedusaContainer,
  holder: AccountHolderRow,
): Promise<AccountPaymentMethodPayload[]> {
  const paymentService = container.resolve(Modules.PAYMENT);
  const methods = await paymentService.listPaymentMethods({
    provider_id: PAYMENT_PROVIDER_ID,
    context: holderContext(holder),
  });
  // A Stripe hiccup must not blank the whole list; the failure is captured
  // and the list renders with no default marked (writes still fail loudly).
  let defaultId: string | null = null;
  try {
    defaultId = await fetchStripeDefaultPaymentMethod(
      stripeCustomerId(holder),
    );
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "account-payments", operation: "defaultMethodLookup" },
    });
  }

  return (methods ?? []).map(
    (method: {
      id: string;
      data?: Record<string, unknown> | null;
    }): AccountPaymentMethodPayload => {
      const data = (method.data ?? {}) as StripePaymentMethodLike;
      const type = textOrNull(data.type) ?? "card";
      const card = data.card;
      const created =
        typeof data.created === "number" && Number.isFinite(data.created)
          ? new Date(data.created * 1000).toISOString()
          : null;
      return {
        id: method.id,
        type,
        brand: textOrNull(card?.brand) ?? type,
        last4: textOrNull(card?.last4),
        exp_month: numberOrNull(card?.exp_month),
        exp_year: numberOrNull(card?.exp_year),
        holder_name: textOrNull(data.billing_details?.name),
        cashtag: textOrNull(data.cashapp?.cashtag),
        is_default: method.id === defaultId,
        created_at: created,
      };
    },
  );
}

export function holderCustomerId(holder: AccountHolderRow): string {
  return stripeCustomerId(holder);
}

export function holderContextData(holder: AccountHolderRow) {
  return holderContext(holder);
}

export async function assertPaymentMethodOwned(
  container: MedusaContainer,
  holder: AccountHolderRow,
  paymentMethodId: string,
): Promise<void> {
  const methods = await listPaymentMethodsPayload(container, holder);
  if (!methods.some((method) => method.id === paymentMethodId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Payment method was not found on this account.",
    );
  }
}
