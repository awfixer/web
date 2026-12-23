import { randomUUID } from "node:crypto";
import type {
  IPaymentModuleService,
  MedusaContainer,
} from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils";
import {
  createCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  cancelSubscriptionWorkflow,
  createSubscriptionFromCartWorkflow,
  pauseSubscriptionWorkflow,
  resumeSubscriptionWorkflow,
  runDunningRetryWorkflow,
  updateSubscriptionPaymentMethodWorkflow,
} from "@reorderjs/reorder/workflows";

import {
  getAccountCustomer,
  type AccountCustomerRow,
  type AccountHolderRow,
} from "./account-customer";
import {
  buildPaymentMethodsResponse,
  ensureAccountHolder,
  listPaymentMethodsPayload,
  PAYMENT_PROVIDER_ID,
} from "./account-payments";
import {
  resolveAccountCustomerIds,
  toIsoString,
  toNumber,
} from "./account-utils";
import {
  STORE_CREDIT_PROVIDER_ID,
} from "./store-credit-payment-runtime";
import {
  SUBSCRIPTION_TIERS,
  type SubscriptionTier,
} from "./subscription-plans";

const ACTIVE_SUBSCRIPTION_STATUSES = ["active", "paused", "past_due"];
const RETRYABLE_DUNNING_STATUSES = [
  "open",
  "retry_scheduled",
  "awaiting_manual_resolution",
];

type RegionRow = {
  id: string;
  currency_code: string;
  payment_providers?: Array<{ id?: string | null } | null> | null;
};

type StoreContext = {
  region: RegionRow;
  currencyCode: string;
  salesChannelId: string;
};

type ProductPriceRow = {
  amount?: unknown;
  currency_code?: string | null;
};

type ProductRow = {
  id: string;
  title?: string | null;
  handle?: string | null;
  description?: string | null;
  status?: string | null;
  metadata?: Record<string, unknown> | null;
  variants?: Array<{
    id: string;
    title?: string | null;
    sku?: string | null;
    prices?: ProductPriceRow[] | null;
  }> | null;
};

type PlanOfferRow = {
  id: string;
  product_id: string;
  allowed_frequencies?: Array<{
    interval?: string | null;
    value?: number | string | null;
  }> | null;
};

export type SubscriptionPlanView = {
  tier: SubscriptionTier;
  title: string;
  handle: string;
  description: string | null;
  features: string[];
  product_id: string | null;
  variant_id: string | null;
  variant_title: string | null;
  price: number | null;
  currency_code: string;
  interval: "month";
  interval_value: 1;
  available: boolean;
  offer_id: string | null;
};

type SubscriptionRow = {
  id: string;
  reference: string;
  status: string;
  created_at?: unknown;
  started_at?: unknown;
  next_renewal_at?: unknown;
  last_renewal_at?: unknown;
  paused_at?: unknown;
  cancelled_at?: unknown;
  cancel_effective_at?: unknown;
  frequency_interval: string;
  frequency_value: number;
  skip_next_cycle?: boolean;
  is_trial?: boolean;
  trial_ends_at?: unknown;
  product_id: string;
  variant_id: string;
  product_snapshot?: {
    product_title?: string | null;
    variant_title?: string | null;
  } | null;
  payment_context?: {
    payment_provider_id?: string | null;
    payment_method_reference?: string | null;
  } | null;
  pending_update_data?: {
    variant_id?: string | null;
    variant_title?: string | null;
    effective_at?: string | null;
  } | null;
};

type DunningCaseRow = {
  id: string;
  subscription_id: string;
  status: string;
  attempt_count: number;
  max_attempts: number;
  next_retry_at?: unknown;
  last_payment_error_code?: string | null;
  last_payment_error_message?: string | null;
};

type StoreCreditAccountRow = {
  id: string;
  currency_code: string;
  customer_id?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
};

type StoreCreditAccountView = {
  id: string;
  currency_code: string;
  balance: number;
  credits: number;
  debits: number;
  created_at: string | null;
  updated_at: string | null;
};

type StoreCreditService = {
  retrieveAccountStats(input: { account_id: string }): Promise<{
    balance: unknown;
    credits: unknown;
    debits: unknown;
  }>;
};

type LockingService = {
  acquire(
    keys: string | string[],
    options?: { expire?: number; ownerId?: string },
  ): Promise<void>;
  release(
    keys: string | string[],
    options?: { ownerId?: string },
  ): Promise<unknown>;
};

type QueryService = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: Record<string, unknown>;
    options?: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};

function queryOf(container: MedusaContainer): QueryService {
  return container.resolve(ContainerRegistrationKeys.QUERY) as QueryService;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readFeatures(metadata: Record<string, unknown> | null | undefined): string[] {
  const value = metadata?.features;
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function planTierByName(value: string): SubscriptionTier | null {
  const normalized = value.trim().toLowerCase();
  return (
    SUBSCRIPTION_TIERS.find((plan) => plan.tier === normalized)?.tier ?? null
  );
}

async function resolveStoreContext(
  container: MedusaContainer,
): Promise<StoreContext> {
  const query = queryOf(container);
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "currency_code", "payment_providers.id"],
    pagination: { take: 50 },
  });
  const regionRows = (regions as RegionRow[]) ?? [];
  // Subscription plans are quoted in USD. Medusa exposes every configured
  // region (the starter seed creates Europe/EUR before US/USD), so choose the
  // USD region explicitly instead of whichever region sorts first.
  const region =
    regionRows.find(
      (entry) => entry.currency_code.toLowerCase() === "usd",
    ) ?? regionRows[0];
  if (!region) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "No store region is configured yet.",
    );
  }

  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id"],
    pagination: { take: 1 },
  });
  const store = stores[0] as
    | { id: string; default_sales_channel_id?: string | null }
    | undefined;
  let salesChannelId = store?.default_sales_channel_id ?? null;
  if (!salesChannelId) {
    const { data: channels } = await query.graph({
      entity: "sales_channel",
      fields: ["id"],
      pagination: { take: 1 },
    });
    salesChannelId = (channels[0] as { id?: string } | undefined)?.id ?? null;
  }
  if (!salesChannelId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "No sales channel is configured yet.",
    );
  }

  return {
    region,
    currencyCode: region.currency_code.toLowerCase(),
    salesChannelId,
  };
}

function regionSupportsProvider(region: RegionRow, providerId: string): boolean {
  return (region.payment_providers ?? []).some(
    (provider) => provider?.id === providerId,
  );
}

export async function loadSubscriptionPlans(
  container: MedusaContainer,
  currencyCode: string,
): Promise<SubscriptionPlanView[]> {
  const query = queryOf(container);
  const handles = SUBSCRIPTION_TIERS.map((plan) => plan.handle);
  const { data: products } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "handle",
      "description",
      "status",
      "metadata",
      "variants.id",
      "variants.title",
      "variants.sku",
      "variants.prices.amount",
      "variants.prices.currency_code",
    ],
    filters: { handle: handles },
  });
  const productRows = (products as ProductRow[]) ?? [];
  const productByHandle = new Map(
    productRows.map((product) => [product.handle ?? "", product]),
  );

  const productIds = productRows.map((product) => product.id);
  const offersByProduct = new Map<string, PlanOfferRow>();
  if (productIds.length) {
    const { data: offers } = await query.graph({
      entity: "plan_offer",
      fields: ["id", "product_id", "allowed_frequencies", "is_enabled"],
      filters: {
        scope: "product",
        product_id: productIds,
        is_enabled: true,
      },
    });
    for (const offer of offers as PlanOfferRow[]) {
      offersByProduct.set(offer.product_id, offer);
    }
  }

  return SUBSCRIPTION_TIERS.map((plan) => {
    const product = productByHandle.get(plan.handle);
    const offer = product ? offersByProduct.get(product.id) : undefined;
    const variant = product?.variants?.[0] ?? null;
    const prices = variant?.prices ?? [];
    const price =
      prices.find(
        (entry) =>
          entry.currency_code?.toLowerCase() === currencyCode.toLowerCase(),
      ) ?? prices[0];
    const amount =
      price?.amount === undefined || price?.amount === null
        ? null
        : toNumber(price.amount);
    const monthly = (offer?.allowed_frequencies ?? []).some(
      (frequency) =>
        String(frequency.interval) === "month" &&
        Number(frequency.value) === 1,
    );
    const available =
      !!product &&
      product.status === "published" &&
      !!variant &&
      !!offer &&
      monthly &&
      amount !== null;

    return {
      tier: plan.tier,
      title: product?.title ?? plan.title,
      handle: plan.handle,
      description: product?.description ?? plan.description,
      features: readFeatures(product?.metadata),
      product_id: product?.id ?? null,
      variant_id: variant?.id ?? null,
      variant_title: variant?.title ?? null,
      price: amount,
      currency_code: (price?.currency_code ?? currencyCode).toLowerCase(),
      interval: "month" as const,
      interval_value: 1 as const,
      available,
      offer_id: offer?.id ?? null,
    };
  });
}

async function loadStoreCreditAccounts(
  container: MedusaContainer,
  customerIds: string[],
): Promise<StoreCreditAccountView[]> {
  if (!customerIds.length) return [];
  const query = queryOf(container);
  const storeCredit = container.resolve("store_credit") as StoreCreditService;
  const { data } = await query.graph({
    entity: "store_credit_account",
    fields: [
      "id",
      "currency_code",
      "customer_id",
      "created_at",
      "updated_at",
    ],
    filters: { customer_id: customerIds },
    pagination: { take: 50, order: { created_at: "DESC" } },
  });
  const accounts = (data as StoreCreditAccountRow[]) ?? [];
  return await Promise.all(
    accounts.map(async (account) => {
      const stats = await storeCredit.retrieveAccountStats({
        account_id: account.id,
      });
      return {
        id: account.id,
        currency_code: account.currency_code.toLowerCase(),
        balance: toNumber(stats.balance),
        credits: toNumber(stats.credits),
        debits: toNumber(stats.debits),
        created_at: toIsoString(account.created_at),
        updated_at: toIsoString(account.updated_at),
      };
    }),
  );
}

function findStoreCreditAccount(
  accounts: StoreCreditAccountView[],
  currencyCode: string,
): StoreCreditAccountView | null {
  return (
    accounts.find(
      (account) =>
        account.currency_code.toLowerCase() === currencyCode.toLowerCase(),
    ) ?? null
  );
}

async function loadSubscriptionRows(
  container: MedusaContainer,
  subscriptionIds: string[],
): Promise<DunningCaseRow[]> {
  if (!subscriptionIds.length) return [];
  const { data } = await queryOf(container).graph({
    entity: "dunning_case",
    fields: [
      "id",
      "subscription_id",
      "status",
      "attempt_count",
      "max_attempts",
      "next_retry_at",
      "last_payment_error_code",
      "last_payment_error_message",
    ],
    filters: {
      subscription_id: subscriptionIds,
      status: [
        "open",
        "retry_scheduled",
        "retrying",
        "awaiting_manual_resolution",
      ],
    },
  });
  return (data as DunningCaseRow[]) ?? [];
}

async function loadSubscriptionsView(
  container: MedusaContainer,
  customerIds: string[],
  plans: SubscriptionPlanView[],
) {
  if (!customerIds.length) return [];
  const query = queryOf(container);
  const { data } = await query.graph({
    entity: "subscription",
    fields: [
      "id",
      "reference",
      "status",
      "created_at",
      "started_at",
      "next_renewal_at",
      "last_renewal_at",
      "paused_at",
      "cancelled_at",
      "cancel_effective_at",
      "frequency_interval",
      "frequency_value",
      "skip_next_cycle",
      "is_trial",
      "trial_ends_at",
      "product_id",
      "variant_id",
      "product_snapshot",
      "payment_context",
      "pending_update_data",
    ],
    filters: { customer_id: customerIds },
    pagination: { take: 50, order: { created_at: "DESC" } },
  });
  const rows = (data as SubscriptionRow[]) ?? [];
  const dunningCases = await loadSubscriptionRows(
    container,
    rows.map((row) => row.id),
  );
  const dunningBySubscription = new Map<string, DunningCaseRow>();
  for (const dunning of dunningCases) {
    dunningBySubscription.set(dunning.subscription_id, dunning);
  }
  const planByVariant = new Map(
    plans
      .filter((plan) => plan.variant_id)
      .map((plan) => [plan.variant_id as string, plan]),
  );
  const planByProduct = new Map(
    plans
      .filter((plan) => plan.product_id)
      .map((plan) => [plan.product_id as string, plan]),
  );

  return rows.map((row) => {
    const plan =
      planByVariant.get(row.variant_id) ?? planByProduct.get(row.product_id);
    const pending = row.pending_update_data;
    const scheduledPlan = pending?.variant_id
      ? plans.find((candidate) => candidate.variant_id === pending.variant_id) ??
        null
      : null;
    const providerId = row.payment_context?.payment_provider_id ?? null;
    const fundingType = !providerId
      ? null
      : providerId === STORE_CREDIT_PROVIDER_ID
        ? "store_credit"
        : providerId === PAYMENT_PROVIDER_ID
          ? "card"
          : "other";
    const dunning = dunningBySubscription.get(row.id) ?? null;

    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      tier: plan?.tier ?? null,
      product_title:
        row.product_snapshot?.product_title ?? plan?.title ?? "Subscription",
      variant_title:
        row.product_snapshot?.variant_title ??
        plan?.variant_title ??
        pending?.variant_title ??
        null,
      price: plan?.price ?? null,
      currency_code: plan?.currency_code ?? null,
      frequency_interval: row.frequency_interval,
      frequency_value: row.frequency_value,
      interval_label:
        row.frequency_value === 1
          ? `Every ${row.frequency_interval}`
          : `Every ${row.frequency_value} ${row.frequency_interval}s`,
      created_at: toIsoString(row.created_at),
      started_at: toIsoString(row.started_at),
      next_renewal_at: toIsoString(row.next_renewal_at),
      last_renewal_at: toIsoString(row.last_renewal_at),
      paused_at: toIsoString(row.paused_at),
      cancelled_at: toIsoString(row.cancelled_at),
      cancel_effective_at: toIsoString(row.cancel_effective_at),
      skip_next_cycle: row.skip_next_cycle === true,
      is_trial: row.is_trial === true,
      trial_ends_at: toIsoString(row.trial_ends_at),
      funding: {
        type: fundingType,
        provider_id: providerId,
        method_id: row.payment_context?.payment_method_reference ?? null,
      },
      scheduled_plan: pending
        ? {
            tier: scheduledPlan?.tier ?? null,
            title: scheduledPlan?.title ?? pending.variant_title ?? null,
            variant_id: pending.variant_id ?? null,
            effective_at: toIsoString(pending.effective_at),
          }
        : null,
      payment_recovery: dunning
        ? {
            dunning_case_id: dunning.id,
            state: dunning.status,
            retry_eligible: RETRYABLE_DUNNING_STATUSES.includes(dunning.status),
            attempt_count: dunning.attempt_count,
            max_attempts: dunning.max_attempts,
            next_retry_at: toIsoString(dunning.next_retry_at),
            last_error_code: dunning.last_payment_error_code ?? null,
            last_error_message: dunning.last_payment_error_message ?? null,
          }
        : null,
    };
  });
}

async function loadCards(
  container: MedusaContainer,
  customer: AccountCustomerRow,
) {
  try {
    const response = await buildPaymentMethodsResponse(container, customer);
    return response.payment_methods
      .filter((method) => method.type === "card")
      .map((method) => ({
        id: method.id,
        brand: method.brand,
        last4: method.last4,
        exp_month: method.exp_month,
        exp_year: method.exp_year,
        is_default: method.is_default,
      }));
  } catch (error) {
    // A Stripe outage must not hide the subscription page or block a
    // store-credit subscription; card choices simply stay unavailable.
    console.error("account-subscriptions: card lookup failed", error);
    return [];
  }
}

function serializeOverview(input: {
  plans: SubscriptionPlanView[];
  subscriptions: Awaited<ReturnType<typeof loadSubscriptionsView>>;
  storeCreditAccounts: StoreCreditAccountView[];
  cards: Awaited<ReturnType<typeof loadCards>>;
  currencyCode: string;
  region: RegionRow;
}) {
  return {
    plans: input.plans,
    subscriptions: input.subscriptions,
    store_credit_accounts: input.storeCreditAccounts,
    cards: input.cards,
    currency_code: input.currencyCode,
    payment_providers: {
      store_credit: regionSupportsProvider(
        input.region,
        STORE_CREDIT_PROVIDER_ID,
      ),
      card: regionSupportsProvider(input.region, PAYMENT_PROVIDER_ID),
    },
  };
}

export async function getAccountSubscriptionOverview(
  container: MedusaContainer,
  input: { customerId: string; email: string },
) {
  const customer = await getAccountCustomer(container, input.customerId, input.email);
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  const { region, currencyCode } = await resolveStoreContext(container);
  const plans = await loadSubscriptionPlans(container, currencyCode);
  const [subscriptions, storeCreditAccounts, cards] = await Promise.all([
    loadSubscriptionsView(container, customerIds, plans),
    loadStoreCreditAccounts(container, customerIds),
    loadCards(container, customer),
  ]);
  return serializeOverview({
    plans,
    subscriptions,
    storeCreditAccounts,
    cards,
    currencyCode,
    region,
  });
}

async function accountCustomerIds(
  container: MedusaContainer,
  email: string,
  customerId: string,
): Promise<string[]> {
  const ids = await resolveAccountCustomerIds(container, email);
  return ids.length ? ids : [customerId];
}

async function withCustomerLock<T>(
  container: MedusaContainer,
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  const locking = container.resolve(Modules.LOCKING) as LockingService;
  const ownerId = `account-subscription:${randomUUID()}`;
  const lockKey = `account-subscription:${key}`;
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      await locking.acquire(lockKey, { expire: 120, ownerId });
      break;
    } catch (error) {
      if (Date.now() >= deadline) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "Another subscription change is already in progress. Try again in a moment.",
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  try {
    return await run();
  } finally {
    await locking.release(lockKey, { ownerId }).catch(() => undefined);
  }
}

async function assertNoActiveSubscription(
  container: MedusaContainer,
  customerIds: string[],
) {
  if (!customerIds.length) return;
  const { data } = await queryOf(container).graph({
    entity: "subscription",
    fields: ["id", "status"],
    filters: {
      customer_id: customerIds,
      status: ACTIVE_SUBSCRIPTION_STATUSES,
    },
    pagination: { take: 1 },
  });
  if ((data as unknown[]).length) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "You already have an active subscription. Change your plan instead of starting a second one.",
    );
  }
}

async function findOwnedSubscription(
  container: MedusaContainer,
  input: { subscriptionId: string; customerIds: string[] },
): Promise<{
  id: string;
  status: string;
  customer_id: string;
  variant_id: string;
  tier: SubscriptionTier | null;
}> {
  const { data } = await queryOf(container).graph({
    entity: "subscription",
    fields: ["id", "status", "customer_id", "variant_id"],
    filters: {
      id: input.subscriptionId,
      customer_id: input.customerIds,
    },
    options: { throwIfKeyNotFound: true },
  });
  const row = (
    data as Array<{
      id: string;
      status: string;
      customer_id: string;
      variant_id: string;
    }>
  )[0];
  if (!row) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Subscription was not found on this account.",
    );
  }
  const { currencyCode } = await resolveStoreContext(container);
  const plans = await loadSubscriptionPlans(container, currencyCode);
  const tier =
    plans.find((plan) => plan.variant_id === row.variant_id)?.tier ?? null;
  return { ...row, tier };
}

async function ensureStoreCreditHolder(
  container: MedusaContainer,
  customer: AccountCustomerRow,
  email: string,
): Promise<AccountHolderRow> {
  const existing = (customer.account_holders ?? []).find(
    (holder) => holder.provider_id === STORE_CREDIT_PROVIDER_ID,
  );
  if (existing) return existing;

  const paymentService = container.resolve<IPaymentModuleService>(Modules.PAYMENT);
  const billingAddress =
    customer.addresses?.find((address) => address.is_default_billing) ??
    customer.addresses?.[0];
  const created = await paymentService.createAccountHolder({
    provider_id: STORE_CREDIT_PROVIDER_ID,
    context: {
      customer: {
        id: customer.id,
        email: customer.email ?? email,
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

  const link = container.resolve(ContainerRegistrationKeys.LINK) as {
    create(data: unknown[]): Promise<unknown>;
  };
  try {
    await link.create([
      {
        [Modules.CUSTOMER]: { customer_id: customer.id },
        [Modules.PAYMENT]: { account_holder_id: created.id },
      },
    ]);
  } catch (error) {
    // A concurrent call may have linked the holder first; re-read below.
    const current = await getAccountCustomer(container, customer.id, email);
    const linked = (current.account_holders ?? []).find(
      (holder) => holder.provider_id === STORE_CREDIT_PROVIDER_ID,
    );
    if (linked) return linked;
    throw error;
  }

  const refreshed = await getAccountCustomer(container, customer.id, email);
  const linked = (refreshed.account_holders ?? []).find(
    (holder) => holder.provider_id === STORE_CREDIT_PROVIDER_ID,
  );
  if (!linked) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Could not link the store credit account holder.",
    );
  }
  return linked;
}

function activeStoreCreditAccount(
  accounts: StoreCreditAccountView[],
  currencyCode: string,
  amount: number,
): StoreCreditAccountView {
  const account = findStoreCreditAccount(accounts, currencyCode);
  if (!account) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `You do not have a store credit account in ${currencyCode.toUpperCase()}.`,
    );
  }
  if (account.balance < amount) {
    const shortfall = Math.max(0, amount - account.balance);
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Not enough store credit: you need ${amount.toFixed(2)} ${currencyCode.toUpperCase()} and have ${account.balance.toFixed(2)} — add ${shortfall.toFixed(2)} ${currencyCode.toUpperCase()} or pay by card.`,
    );
  }
  return account;
}

async function createCheckoutLocked(
  container: MedusaContainer,
  input: {
    customer: AccountCustomerRow;
    customerId: string;
    email: string;
    customerIds: string[];
    tier: SubscriptionTier;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
    skipExistingCheck?: boolean;
  },
) {
  const { region, currencyCode, salesChannelId } = await resolveStoreContext(container);
  const plans = await loadSubscriptionPlans(container, currencyCode);
  const plan = plans.find((entry) => entry.tier === input.tier);
  if (!plan?.available || !plan.variant_id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "That subscription plan is not available right now.",
    );
  }

  if (!input.skipExistingCheck) {
    await assertNoActiveSubscription(container, input.customerIds);
  }

  const storeCreditAccounts = await loadStoreCreditAccounts(
    container,
    input.customerIds,
  );

  if (input.funding === "store_credit") {
    if (!regionSupportsProvider(region, STORE_CREDIT_PROVIDER_ID)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Store credit is not enabled as a payment method yet.",
      );
    }
    // Check the displayed plan price early for a clear error; the provider
    // re-checks the exact cart total at authorization time.
    activeStoreCreditAccount(
      storeCreditAccounts,
      currencyCode,
      plan.price ?? 0,
    );
  } else {
    if (!regionSupportsProvider(region, PAYMENT_PROVIDER_ID)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Card payments are not configured yet.",
      );
    }
  }

  const { result: cart } = await createCartWorkflow(container).run({
    input: {
      region_id: region.id,
      customer_id: input.customerId,
      email: input.email,
      sales_channel_id: salesChannelId,
      currency_code: currencyCode,
      metadata: {
        purchase_mode: "subscription",
        subscription_tier: plan.tier,
      },
      items: [
        {
          variant_id: plan.variant_id,
          quantity: 1,
          requires_shipping: false,
          metadata: {
            is_subscription: true,
            frequency_interval: "month",
            frequency_value: 1,
          },
        },
      ],
    },
  });

  const cartId = cart.id;
  const cartTotal = toNumber(cart.total ?? plan.price ?? 0);

  let providerId: string;
  let sessionData: Record<string, unknown>;

  if (input.funding === "store_credit") {
    const account = activeStoreCreditAccount(
      storeCreditAccounts,
      currencyCode,
      cartTotal,
    );
    providerId = STORE_CREDIT_PROVIDER_ID;
    sessionData = {
      account_id: account.id,
      customer_id: input.customerId,
      currency_code: currencyCode,
      payment_method: account.id,
      charge_key: `cart:${cartId}`,
      note: `${plan.title} subscription`,
    };
  } else {
    const { customer: currentCustomer, accountHolder } = await ensureAccountHolder(
      container,
      input.customer,
    );
    const methods = await listPaymentMethodsPayload(container, accountHolder);
    const cards = methods.filter((method) => method.type === "card");
    if (!cards.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Add a card in Shop → Payment methods before starting a card-funded subscription.",
      );
    }
    const requested = input.paymentMethodId?.trim();
    const card = requested
      ? cards.find((method) => method.id === requested)
      : cards.find((method) => method.is_default) ?? cards[0];
    if (!card) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "That card was not found on this account.",
      );
    }
    // Keep the local customer object aligned with ensureAccountHolder for any
    // future use in this request.
    input.customer = currentCustomer;
    providerId = PAYMENT_PROVIDER_ID;
    sessionData = {
      payment_method: card.id,
      confirm: true,
      off_session: true,
      capture_method: "automatic",
      setup_future_usage: "off_session",
      metadata: {
        subscription_tier: plan.tier,
        customer_id: input.customerId,
      },
    };
  }

  const { result: paymentCollection } = await createPaymentCollectionForCartWorkflow(
    container,
  ).run({ input: { cart_id: cartId } });

  await createPaymentSessionsWorkflow(container).run({
    input: {
      payment_collection_id: paymentCollection.id,
      provider_id: providerId,
      customer_id: input.customerId,
      data: sessionData,
    },
  });

  const { result } = await createSubscriptionFromCartWorkflow(container).run({
    input: { cart_id: cartId },
  });
  const subscription = Array.isArray(result.subscription)
    ? result.subscription[0]
    : result.subscription;
  const order = Array.isArray(result.order) ? result.order[0] : result.order;

  if (!subscription?.id) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The subscription was not created.",
    );
  }

  return {
    subscription_id: subscription.id as string,
    subscription_reference:
      (subscription.reference as string | undefined) ?? null,
    order_id: (order?.id as string | undefined) ?? null,
  };
}

export async function checkoutSubscription(
  container: MedusaContainer,
  input: {
    customerId: string;
    email: string;
    tier: SubscriptionTier;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
) {
  const customer = await getAccountCustomer(container, input.customerId, input.email);
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  return await withCustomerLock(container, input.customerId, () =>
    createCheckoutLocked(container, {
      customer,
      customerId: input.customerId,
      email: input.email,
      customerIds,
      tier: input.tier,
      funding: input.funding,
      paymentMethodId: input.paymentMethodId,
    }),
  );
}

export async function pauseAccountSubscription(
  container: MedusaContainer,
  input: { customerId: string; email: string; subscriptionId: string; reason?: string },
) {
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  await findOwnedSubscription(container, {
    subscriptionId: input.subscriptionId,
    customerIds,
  });
  await pauseSubscriptionWorkflow(container).run({
    input: {
      id: input.subscriptionId,
      triggered_by: input.customerId,
      reason: input.reason ?? "Paused from the dashboard",
    },
  });
  return { ok: true };
}

export async function resumeAccountSubscription(
  container: MedusaContainer,
  input: { customerId: string; email: string; subscriptionId: string },
) {
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  await findOwnedSubscription(container, {
    subscriptionId: input.subscriptionId,
    customerIds,
  });
  await resumeSubscriptionWorkflow(container).run({
    input: {
      id: input.subscriptionId,
      triggered_by: input.customerId,
      preserve_billing_anchor: true,
    },
  });
  return { ok: true };
}

export async function cancelAccountSubscription(
  container: MedusaContainer,
  input: { customerId: string; email: string; subscriptionId: string },
) {
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  await findOwnedSubscription(container, {
    subscriptionId: input.subscriptionId,
    customerIds,
  });
  await cancelSubscriptionWorkflow(container).run({
    input: {
      id: input.subscriptionId,
      triggered_by: input.customerId,
      effective_at: "end_of_cycle",
      reason: "Canceled from the dashboard",
    },
  });
  return { ok: true };
}

export async function changeAccountSubscriptionPlan(
  container: MedusaContainer,
  input: {
    customerId: string;
    email: string;
    subscriptionId: string;
    tier: SubscriptionTier;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
) {
  return await withCustomerLock(container, input.customerId, async () => {
    const customer = await getAccountCustomer(container, input.customerId, input.email);
    const customerIds = await accountCustomerIds(container, input.email, input.customerId);
    const current = await findOwnedSubscription(container, {
      subscriptionId: input.subscriptionId,
      customerIds,
    });
    if (current.status === "cancelled") {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "A canceled subscription cannot change plans. Start a new subscription instead.",
      );
    }

    if (current.tier === input.tier) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "You are already on that plan.",
      );
    }

    const { currencyCode } = await resolveStoreContext(container);
    const plans = await loadSubscriptionPlans(container, currencyCode);
    const target = plans.find((plan) => plan.tier === input.tier);
    if (!target?.available) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "That subscription plan is not available right now.",
      );
    }

    const created = await createCheckoutLocked(container, {
      customer,
      customerId: input.customerId,
      email: input.email,
      customerIds,
      tier: input.tier,
      funding: input.funding,
      paymentMethodId: input.paymentMethodId,
      skipExistingCheck: true,
    });

    try {
      await cancelSubscriptionWorkflow(container).run({
        input: {
          id: input.subscriptionId,
          triggered_by: input.customerId,
          effective_at: "end_of_cycle",
          reason: `Changed plan to ${target.title}`,
        },
      });
    } catch (error) {
      // Do not leave a charged duplicate subscription behind if the old one
      // could not be retired.
      await cancelSubscriptionWorkflow(container)
        .run({
          input: {
            id: created.subscription_id,
            triggered_by: input.customerId,
            effective_at: "immediately",
            reason: "Rolled back after plan change failed",
          },
        })
        .catch(() => undefined);
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `The plan change could not be completed: ${errorMessage(error)}`,
      );
    }

    return created;
  });
}

export async function changeAccountSubscriptionFunding(
  container: MedusaContainer,
  input: {
    customerId: string;
    email: string;
    subscriptionId: string;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
) {
  const customer = await getAccountCustomer(container, input.customerId, input.email);
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  const subscription = await findOwnedSubscription(container, {
    subscriptionId: input.subscriptionId,
    customerIds,
  });
  if (subscription.status === "cancelled") {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "A canceled subscription cannot change payment methods.",
    );
  }

  const { currencyCode } = await resolveStoreContext(container);
  let providerId: string;
  let paymentMethodId: string;

  if (input.funding === "store_credit") {
    const accounts = await loadStoreCreditAccounts(container, customerIds);
    const account = findStoreCreditAccount(accounts, currencyCode);
    if (!account) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `You do not have a store credit account in ${currencyCode.toUpperCase()}.`,
      );
    }
    await ensureStoreCreditHolder(container, customer, input.email);
    providerId = STORE_CREDIT_PROVIDER_ID;
    paymentMethodId = account.id;
  } else {
    const { accountHolder } = await ensureAccountHolder(container, customer);
    const methods = await listPaymentMethodsPayload(container, accountHolder);
    const cards = methods.filter((method) => method.type === "card");
    const requested = input.paymentMethodId?.trim();
    const card = requested
      ? cards.find((method) => method.id === requested)
      : cards.find((method) => method.is_default) ?? cards[0];
    if (!card) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Add a card in Shop → Payment methods and choose it here.",
      );
    }
    providerId = PAYMENT_PROVIDER_ID;
    paymentMethodId = card.id;
  }

  await updateSubscriptionPaymentMethodWorkflow(container).run({
    input: {
      id: input.subscriptionId,
      provider_id: providerId,
      payment_method_id: paymentMethodId,
      triggered_by: input.customerId,
      actor_type: "customer",
    },
  });

  return { ok: true };
}

export async function retryAccountSubscriptionPayment(
  container: MedusaContainer,
  input: { customerId: string; email: string; subscriptionId: string },
) {
  const customerIds = await accountCustomerIds(container, input.email, input.customerId);
  await findOwnedSubscription(container, {
    subscriptionId: input.subscriptionId,
    customerIds,
  });
  const cases = await loadSubscriptionRows(container, [input.subscriptionId]);
  const retryable = cases.find(
    (entry) =>
      entry.status === "open" ||
      entry.status === "retry_scheduled" ||
      entry.status === "awaiting_manual_resolution",
  );
  if (!retryable) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "There is no failed payment to retry for this subscription.",
    );
  }

  try {
    await runDunningRetryWorkflow(container).run({
      input: {
        dunning_case_id: retryable.id,
        ignore_schedule: true,
        triggered_by: input.customerId,
        reason: "Customer requested retry from the dashboard",
      },
    });
  } catch (error) {
    throw new MedusaError(MedusaError.Types.CONFLICT, errorMessage(error));
  }
  return { ok: true };
}

export function parseSubscriptionTier(value: string): SubscriptionTier {
  const tier = planTierByName(value);
  if (!tier) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Choose Base, Pro, or Max.",
    );
  }
  return tier;
}
