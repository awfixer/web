import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import Medusa, { FetchError } from "@medusajs/js-sdk";
import type { HttpTypes } from "@medusajs/types";
import { env } from "virtual:solid-env/server";

import { hmacSha256Hex, sha256Hex } from "./hmac";
import type { Account } from "../server/account";
import type {
  AccountAddress,
  AccountAddressInput,
  AccountAddressesView,
  AccountGiftCard,
  AccountGiftCardsView,
  AccountOrder,
  AccountOrdersView,
  AccountPaymentMethod,
  AccountPaymentMethodsView,
  AccountPaymentMethodSetupType,
  AccountStoreCreditAccount,
  AccountStoreCreditTransaction,
  AccountStoreCreditView,
  AccountSubscription,
  AccountSubscriptionCard,
  AccountSubscriptionOverview,
  AccountSubscriptionStoreCredit,
  SubscriptionFundingType,
  SubscriptionPaymentRecovery,
  SubscriptionPlan,
  SubscriptionTier,
} from "./account-types";
import {
  deleteAccountCart,
  findAccountCart,
  upsertAccountCart,
  type AccountCartRow,
} from "./shop-db";
import type {
  CartLine,
  CartView,
  ShopCatalog,
  ShopProduct,
  ShopProductResult,
  ShopSearchHit,
  ShopSearchResult,
  ShopVariant,
} from "./shop-types";

const PRODUCT_FIELDS =
  "+metadata,+variants.calculated_price,+variants.inventory_quantity,*variants,*variants.options,*images,*options,*categories";
const CART_FIELDS =
  "+items.*,+items.variant.*,+items.variant.product.*,+shipping_methods.*";
// Storefront SDK calls are time-boxed so a stalled backend fails fast
// instead of hanging the request.
const MEDUSA_TIMEOUT_MS = 10_000;

interface MedusaConfig {
  baseUrl: string;
  publishableKey: string;
  accessClientId?: string;
  accessClientSecret?: string;
}

/** Minimal identity the Medusa customer provisioning and account envelope need. */
export type AccountIdentity = Pick<Account, "id" | "name" | "email">;

type VariantWithPrice = Omit<
  HttpTypes.StoreProductVariant,
  "calculated_price"
> & {
  calculated_price?: {
    calculated_amount?: number | null;
    currency_code?: string | null;
  } | null;
  inventory_quantity?: number | null;
};

function medusaConfig(): MedusaConfig | null {
  const baseUrl = env.MEDUSA_BACKEND_URL?.replace(/\/+$/, "");
  const publishableKey = env.MEDUSA_PUBLISHABLE_KEY;
  if (!baseUrl || !publishableKey) return null;
  return {
    baseUrl,
    publishableKey,
    accessClientId: env.CF_ACCESS_CLIENT_ID,
    accessClientSecret: env.CF_ACCESS_CLIENT_SECRET,
  };
}

function requireMedusaConfig(): MedusaConfig {
  const config = medusaConfig();
  if (!config) {
    throw new Error("The shop backend is not configured yet.");
  }
  return config;
}

function createSdk(config: MedusaConfig): Medusa {
  const sdk = new Medusa({
    baseUrl: config.baseUrl,
    publishableKey: config.publishableKey,
    ...(config.accessClientId && config.accessClientSecret
      ? {
          globalHeaders: {
            "CF-Access-Client-Id": config.accessClientId,
            "CF-Access-Client-Secret": config.accessClientSecret,
          },
        }
      : {}),
    auth: {
      type: "jwt",
      // Per-request SDK instance: keep the JWT in this instance only.
      jwtTokenStorageMethod: "memory",
    },
  });
  // The SDK config has no fetch hook, so wrap the (public) client fetch so
  // every storefront call is time-boxed: a stalled Medusa backend must not
  // hang /llms.txt, shop pages, or cart operations on a runtime where fetch
  // has no default timeout. The signed account fetch below sets its own.
  const innerFetch = sdk.client.fetch_.bind(sdk.client);
  sdk.client.fetch_ = (input, init) =>
    innerFetch(input, {
      ...init,
      signal: init?.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(MEDUSA_TIMEOUT_MS)])
        : AbortSignal.timeout(MEDUSA_TIMEOUT_MS),
    });
  return sdk;
}

function isNotFound(error: unknown): boolean {
  return error instanceof FetchError && error.status === 404;
}

function toShopVariant(
  variant: VariantWithPrice,
  fallbackCurrency: string,
): ShopVariant {
  const price = variant.calculated_price;
  return {
    id: variant.id,
    title: variant.title ?? "Default",
    options:
      variant.options
        ?.map((option) => option.value)
        .filter((value): value is string => Boolean(value)) ?? [],
    amount: price?.calculated_amount ?? null,
    currencyCode: (price?.currency_code ?? fallbackCurrency).toLowerCase(),
    inventoryQuantity: variant.inventory_quantity ?? null,
  };
}

function toShopProduct(
  product: HttpTypes.StoreProduct,
  fallbackCurrency: string,
): ShopProduct {
  const metadata = product.metadata as Record<string, unknown> | null | undefined;
  const images = (product.images ?? [])
    .map((image) => image.url)
    .filter((url): url is string => Boolean(url));
  if (product.thumbnail && !images.includes(product.thumbnail)) {
    images.unshift(product.thumbnail);
  }
  const handle = product.handle ?? product.id;
  const rawTier = metadata?.subscription_tier;
  const subscriptionTier =
    rawTier === "base" || rawTier === "pro" || rawTier === "max"
      ? rawTier
      : metadata?.subscription_plan === true &&
          (handle === "base" || handle === "pro" || handle === "max")
        ? handle
        : null;
  return {
    id: product.id,
    title: product.title ?? "Untitled",
    description: product.description ?? null,
    handle,
    thumbnail: product.thumbnail ?? null,
    images,
    isTestItem: metadata?.test_item === true,
    subscriptionTier,
    variants: ((product.variants ?? []) as VariantWithPrice[]).map((variant) =>
      toShopVariant(variant, fallbackCurrency),
    ),
  };
}

function toCartView(cart: HttpTypes.StoreCart): CartView {
  const items: CartLine[] = (cart.items ?? []).map((item) => ({
    id: item.id,
    title: item.product_title ?? item.title ?? "Item",
    variantTitle: item.variant_title ?? item.subtitle ?? null,
    thumbnail: item.thumbnail ?? item.variant?.thumbnail ?? null,
    quantity: item.quantity ?? 1,
    unitPrice: item.unit_price ?? 0,
    total: item.total ?? item.subtotal ?? 0,
  }));

  return {
    items,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotal: cart.subtotal ?? cart.item_subtotal ?? 0,
    total: cart.total ?? 0,
    currencyCode: (cart.currency_code ?? "usd").toLowerCase(),
  };
}

async function getDefaultRegion(sdk: Medusa) {
  const { regions } = await sdk.store.region.list();
  // The storefront prices in USD; Medusa can have additional regional
  // currencies (for example the starter Europe/EUR region), so prefer the USD
  // region over whichever region happens to come back first.
  const region =
    regions?.find(
      (entry) => (entry.currency_code ?? "").toLowerCase() === "usd",
    ) ?? regions?.[0];
  if (!region) {
    throw new Error("Medusa has no region configured yet.");
  }
  return region;
}

export async function loadShopCatalog(): Promise<ShopCatalog> {
  const config = medusaConfig();
  if (!config) return { configured: false, products: [] };

  try {
    const sdk = createSdk(config);
    const region = await getDefaultRegion(sdk);
    const { products } = await sdk.store.product.list({
      limit: 100,
      region_id: region.id,
      fields: PRODUCT_FIELDS,
    });

    return {
      configured: true,
      products: (products ?? []).map((product) =>
        toShopProduct(product, region.currency_code ?? "usd"),
      ),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadShopCatalog" },
    });
    console.error("medusa: failed to load product catalog", error);
    return {
      configured: true,
      products: [],
      error: "The shop backend could not be reached.",
    };
  }
}

export async function loadShopProduct(
  identifier: string,
): Promise<ShopProductResult> {
  const config = medusaConfig();
  if (!config) return { configured: false, product: null };

  const query = identifier.trim();
  if (!query) return { configured: true, product: null };

  try {
    const sdk = createSdk(config);
    const region = await getDefaultRegion(sdk);
    const fallbackCurrency = region.currency_code ?? "usd";

    let product: HttpTypes.StoreProduct | undefined;
    if (query.startsWith("prod_")) {
      try {
        const result = await sdk.store.product.retrieve(query, {
          region_id: region.id,
          fields: PRODUCT_FIELDS,
        });
        product = result.product;
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    } else {
      const { products } = await sdk.store.product.list({
        handle: query,
        limit: 1,
        region_id: region.id,
        fields: PRODUCT_FIELDS,
      });
      product = products?.[0];
    }

    return {
      configured: true,
      product: product ? toShopProduct(product, fallbackCurrency) : null,
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadShopProduct" },
      extra: { identifier: query },
    });
    console.error("medusa: failed to load product", error);
    return {
      configured: true,
      product: null,
      error: "The shop backend could not be reached.",
    };
  }
}

interface StoreSearchHit {
  id?: string;
  document?: Record<string, unknown> | null;
}

interface StoreSearchResponse {
  results?: {
    hits?: StoreSearchHit[];
    metadata?: { count?: number | null };
  }[];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function searchShopProducts(input: {
  query: string;
  limit?: number;
}): Promise<ShopSearchResult> {
  const query =
    typeof input?.query === "string" ? input.query.trim().slice(0, 120) : "";
  const take = Math.min(
    Math.max(Number.isFinite(input?.limit) ? Math.trunc(input.limit!) : 24, 1),
    48,
  );
  const config = medusaConfig();
  if (!config) return { configured: false, query, hits: [], count: 0 };
  if (!query) return { configured: true, query, hits: [], count: 0 };

  try {
    const sdk = createSdk(config);
    const region = await getDefaultRegion(sdk);
    const currency = (region.currency_code ?? "usd").toLowerCase();
    const response = await sdk.client.fetch<StoreSearchResponse>(
      "/store/search",
      {
        method: "POST",
        body: {
          entity: "product",
          filters: { q: query },
          pagination: { take },
          fields: [
            "id",
            "title",
            "description",
            "handle",
            "thumbnail",
            "category",
            "labels",
            "option_values",
            "test_item",
            `min_price_${currency}`,
            `max_price_${currency}`,
            `original_price_${currency}`,
            `on_sale_${currency}`,
          ],
          search_options: { count: "exact" },
        },
      },
    );

    const result = response.results?.[0];
    const hits: ShopSearchHit[] = [];
    for (const hit of result?.hits ?? []) {
      const document = hit.document;
      if (!document) continue;
      const id = typeof document.id === "string" ? document.id : hit.id;
      const handle =
        typeof document.handle === "string" ? document.handle : null;
      const title = typeof document.title === "string" ? document.title : null;
      if (!id || !handle || !title) continue;
      hits.push({
        id,
        title,
        description:
          typeof document.description === "string"
            ? document.description
            : null,
        handle,
        thumbnail:
          typeof document.thumbnail === "string" ? document.thumbnail : null,
        categories: stringList(document.category),
        labels: stringList(document.labels),
        optionValues: stringList(document.option_values),
        isTestItem: document.test_item === true,
        amount: numberOrNull(document[`min_price_${currency}`]),
        originalAmount: numberOrNull(
          document[`original_price_${currency}`],
        ),
        onSale: document[`on_sale_${currency}`] === true,
        currencyCode: currency,
      });
    }

    return {
      configured: true,
      query,
      hits,
      count: result?.metadata?.count ?? hits.length,
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "searchShopProducts" },
      extra: { query },
    });
    console.error("medusa: failed to search products", error);
    return {
      configured: true,
      query,
      hits: [],
      count: 0,
      error: "The shop search could not be reached.",
    };
  }
}

async function deriveCustomerPassword(account: AccountIdentity): Promise<string> {
  const secret = env.MEDUSA_CUSTOMER_SECRET ?? env.BETTER_AUTH_SECRET;
  const signature = await hmacSha256Hex(
    secret,
    `medusa-customer:v1:${account.id}`,
  );
  const token = btoa(
    Array.from(
      { length: signature.length / 2 },
      (_, index) =>
        String.fromCharCode(
          Number.parseInt(signature.slice(index * 2, index * 2 + 2), 16),
        ),
    ).join(""),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return `acw-${token}`;
}

/**
 * Ensures a Medusa customer exists for the Better Auth account and returns an
 * SDK authenticated as that customer. The customer credentials are derived
 * from the account id and a server secret, so the user never sees or manages
 * a second login.
 */
async function provisionCustomerSdkUncached(
  account: AccountIdentity,
  config: MedusaConfig,
): Promise<{ sdk: Medusa; customerId: string }> {
  const password = await deriveCustomerPassword(account);
  const sdk = createSdk(config);

  const login = async (): Promise<boolean> => {
    try {
      const token = await sdk.auth.login("customer", "emailpass", {
        email: account.email,
        password,
      });
      if (typeof token !== "string") {
        throw new Error(
          "The Medusa customer account requires additional verification.",
        );
      }
      return true;
    } catch (error) {
      const status = error instanceof FetchError ? error.status : undefined;
      if (status === 400 || status === 401) return false;
      throw error;
    }
  };

  const retrieveCustomerId = async (): Promise<string | null> => {
    try {
      const { customer } = await sdk.store.customer.retrieve();
      return customer.id;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  };

  const createCustomer = async (): Promise<string> => {
    const { customer } = await sdk.store.customer.create({
      email: account.email,
      first_name: account.name.trim() || account.email,
    });
    return customer.id;
  };

  if (await login()) {
    const customerId = await retrieveCustomerId();
    if (customerId) return { sdk, customerId };
    // A previous attempt may have created the auth identity without the
    // customer record; finish provisioning with the current session.
    return { sdk, customerId: await createCustomer() };
  }

  try {
    await sdk.auth.register("customer", "emailpass", {
      email: account.email,
      password,
    });
  } catch (error) {
    // Another flow registered the same email between login and register.
    const status = error instanceof FetchError ? error.status : undefined;
    if (status !== 400 && status !== 401 && status !== 409) throw error;
    if (!(await login())) throw error;
    const customerId =
      (await retrieveCustomerId()) ?? (await createCustomer());
    return { sdk, customerId };
  }

  const customerId = await createCustomer();

  // `register` returns a token without an actor; log in once more so the
  // token carries the new customer actor id.
  if (!(await login())) {
    throw new Error(
      "The Medusa customer account requires additional verification.",
    );
  }
  return { sdk, customerId };
}

// Concurrent dashboard reads (addresses + payment methods) and cart calls can
// hit provisioning at the same time. Share one in-flight login/register so a
// brand-new account cannot race itself into two auth/customer creations.
const provisioningInFlight = new Map<
  string,
  Promise<{ sdk: Medusa; customerId: string }>
>();

async function provisionCustomerSdk(
  account: AccountIdentity,
  config: MedusaConfig,
): Promise<{ sdk: Medusa; customerId: string }> {
  const pending = provisioningInFlight.get(account.id);
  if (pending) return pending;
  const promise = provisionCustomerSdkUncached(account, config);
  provisioningInFlight.set(account.id, promise);
  try {
    return await promise;
  } finally {
    if (provisioningInFlight.get(account.id) === promise) {
      provisioningInFlight.delete(account.id);
    }
  }
}

/**
 * Returns the Medusa customer id owned by this Better Auth account. Writes
 * (addresses and saved payment methods) use this canonical customer so they
 * stay aligned with the customer the cart/checkout flow uses.
 */
async function accountCustomerContext(
  account: AccountIdentity,
  config?: MedusaConfig,
): Promise<{ config: MedusaConfig; customerId: string }> {
  const resolved = config ?? requireMedusaConfig();
  const { customerId } = await provisionCustomerSdk(account, resolved);
  return { config: resolved, customerId };
}

async function ensureAccountCartUncached(
  account: Account,
  config: MedusaConfig,
) {
  const { sdk, customerId } = await provisionCustomerSdk(account, config);
  const region = await getDefaultRegion(sdk);
  const { cart } = await sdk.store.cart.create({ region_id: region.id });
  await upsertAccountCart(account.id, cart.id, customerId);

  const created = await findAccountCart(account.id);
  if (!created) throw new Error("Could not save the account cart.");
  return created;
}

// Concurrent cart operations for a brand-new account would otherwise each
// pass the findAccountCart check and create two Medusa carts (the second
// upsert wins and the other cart's items vanish). Share one in-flight
// promise per account, mirroring provisionCustomerSdk.
const ensureCartInFlight = new Map<string, Promise<AccountCartRow>>();

async function ensureAccountCart(account: Account, config: MedusaConfig) {
  const existing = await findAccountCart(account.id);
  if (existing) return existing;

  const pending = ensureCartInFlight.get(account.id);
  if (pending) return pending;
  const promise = ensureAccountCartUncached(account, config);
  ensureCartInFlight.set(account.id, promise);
  try {
    return await promise;
  } finally {
    if (ensureCartInFlight.get(account.id) === promise) {
      ensureCartInFlight.delete(account.id);
    }
  }
}

async function retrieveAccountCart(
  sdk: Medusa,
  cartId: string,
): Promise<HttpTypes.StoreCart> {
  const { cart } = await sdk.store.cart.retrieve(cartId, {
    fields: CART_FIELDS,
  });
  return cart;
}

export async function loadCartForAccount(
  account: Account,
): Promise<CartView | null> {
  const config = medusaConfig();
  if (!config) return null;

  const row = await findAccountCart(account.id);
  if (!row) return null;

  const sdk = createSdk(config);
  try {
    return toCartView(await retrieveAccountCart(sdk, row.medusaCartId));
  } catch (error) {
    if (isNotFound(error)) {
      await deleteAccountCart(account.id);
      return null;
    }
    throw error;
  }
}

export async function addAccountCartItem(
  account: Account,
  variantId: string,
  quantity: number,
): Promise<CartView> {
  const config = requireMedusaConfig();
  if (!variantId.trim()) throw new Error("Choose a product variant.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new Error("Quantity must be between 1 and 99.");
  }

  let row = await ensureAccountCart(account, config);
  const sdk = createSdk(config);

  const add = async () => {
    await sdk.store.cart.createLineItem(row.medusaCartId, {
      variant_id: variantId,
      quantity,
    });
    return toCartView(await retrieveAccountCart(sdk, row.medusaCartId));
  };

  try {
    return await add();
  } catch (error) {
    // The Medusa database may have been reset while our mapping survived.
    if (!isNotFound(error)) throw error;
    await deleteAccountCart(account.id);
    row = await ensureAccountCart(account, config);
    return add();
  }
}

export async function updateAccountCartItem(
  account: Account,
  itemId: string,
  quantity: number,
): Promise<CartView> {
  const config = requireMedusaConfig();
  if (!itemId.trim()) throw new Error("Missing cart item.");
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
    throw new Error("Quantity must be between 0 and 99.");
  }

  const row = await findAccountCart(account.id);
  if (!row) throw new Error("Your cart is empty.");

  const sdk = createSdk(config);
  if (quantity === 0) {
    await sdk.store.cart.deleteLineItem(row.medusaCartId, itemId);
  } else {
    await sdk.store.cart.updateLineItem(row.medusaCartId, itemId, {
      quantity,
    });
  }
  return toCartView(await retrieveAccountCart(sdk, row.medusaCartId));
}

export async function removeAccountCartItem(
  account: Account,
  itemId: string,
): Promise<CartView> {
  const config = requireMedusaConfig();
  if (!itemId.trim()) throw new Error("Missing cart item.");

  const row = await findAccountCart(account.id);
  if (!row) throw new Error("Your cart is empty.");

  const sdk = createSdk(config);
  await sdk.store.cart.deleteLineItem(row.medusaCartId, itemId);
  return toCartView(await retrieveAccountCart(sdk, row.medusaCartId));
}

// ---------------------------------------------------------------------------
// Account commerce reads
//
// These call signed, read-only endpoints on the Medusa backend through the
// Worker. The Medusa routes resolve customers by the verified Better Auth
// email (including admin-created guest customers and any duplicates), so the
// dashboard works before a cart/customer link exists and never trusts a
// client-supplied email or Medusa id.

type AccountEndpoint =
  | "/store/account/store-credit"
  | "/store/account/orders"
  | "/store/account/subscriptions"
  | "/store/account/gift-cards"
  | "/store/account/addresses"
  | "/store/account/addresses/create"
  | "/store/account/addresses/update"
  | "/store/account/addresses/delete"
  | "/store/account/payment-methods"
  | "/store/account/payment-methods/setup-intent"
  | "/store/account/payment-methods/delete"
  | "/store/account/payment-methods/default"
  | "/store/account/subscriptions/checkout"
  | `/store/account/subscriptions/${string}/pause`
  | `/store/account/subscriptions/${string}/resume`
  | `/store/account/subscriptions/${string}/cancel`
  | `/store/account/subscriptions/${string}/plan`
  | `/store/account/subscriptions/${string}/funding`
  | `/store/account/subscriptions/${string}/retry-payment`;

function finiteNumber(value: unknown): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function requestAccountResource<T>(
  config: MedusaConfig,
  path: AccountEndpoint,
  account: AccountIdentity,
  payload: Record<string, unknown> = {},
  timeoutMs = 10_000,
): Promise<T> {
  const secret = env.ACCOUNT_API_SECRET;
  if (!secret) {
    throw new Error("The account service is not configured yet.");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({
    ...payload,
    accountId: account.id,
    email: account.email,
  });
  const bodyHash = await sha256Hex(body);
  // Must match medusa/src/api/store/account/middlewares.ts: the envelope
  // binds timestamp, method, path, identity, and the body hash. Deploy the
  // two services together — a mismatch fails every account write.
  const signature = await hmacSha256Hex(
    secret,
    [
      timestamp,
      "POST",
      path,
      account.id,
      account.email,
      bodyHash,
    ].join("\n"),
  );
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
    "x-publishable-api-key": config.publishableKey,
    "x-acw-account-timestamp": timestamp,
    "x-acw-account-signature": signature,
  };
  if (config.accessClientId && config.accessClientSecret) {
    headers["CF-Access-Client-Id"] = config.accessClientId;
    headers["CF-Access-Client-Secret"] = config.accessClientSecret;
  }

  const response = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    let message = `The account request failed (HTTP ${response.status}).`;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === "string" && body.message.trim()) {
        message = body.message.trim();
      }
    } catch {
      // Keep the generic message when the response is not JSON.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

interface RawStoreCreditTransaction {
  type?: unknown;
  amount?: unknown;
  note?: unknown;
  reference?: unknown;
  reference_id?: unknown;
  created_at?: unknown;
}

interface RawStoreCreditAccount {
  currency_code?: unknown;
  balance?: unknown;
  credits?: unknown;
  debits?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  transactions?: RawStoreCreditTransaction[] | null;
}

function mapStoreCreditTransaction(
  transaction: RawStoreCreditTransaction,
): AccountStoreCreditTransaction {
  return {
    type: transaction.type === "debit" ? "debit" : "credit",
    amount: finiteNumber(transaction.amount),
    note: stringOrNull(transaction.note),
    reference: stringOrNull(transaction.reference),
    referenceId: stringOrNull(transaction.reference_id),
    createdAt: isoOrNull(transaction.created_at),
  };
}

function mapStoreCreditAccount(
  account: RawStoreCreditAccount,
): AccountStoreCreditAccount {
  return {
    currencyCode: (
      stringOrNull(account.currency_code) ?? "usd"
    ).toLowerCase(),
    balance: finiteNumber(account.balance),
    credits: finiteNumber(account.credits),
    debits: finiteNumber(account.debits),
    createdAt: isoOrNull(account.created_at),
    updatedAt: isoOrNull(account.updated_at),
    transactions: (account.transactions ?? []).map(mapStoreCreditTransaction),
  };
}

export async function loadAccountStoreCredit(
  account: Account,
): Promise<AccountStoreCreditView> {
  const config = medusaConfig();
  if (!config) return { configured: false, accounts: [] };

  try {
    const response = await requestAccountResource<{
      store_credit_accounts?: RawStoreCreditAccount[];
    }>(config, "/store/account/store-credit", account);
    return {
      configured: true,
      accounts: (response.store_credit_accounts ?? []).map(
        mapStoreCreditAccount,
      ),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadAccountStoreCredit" },
    });
    console.error("medusa: failed to load account store credit", error);
    return {
      configured: true,
      accounts: [],
      error: "Your store credit could not be loaded right now.",
    };
  }
}

interface RawOrderItem {
  title?: unknown;
  product_title?: unknown;
  variant_title?: unknown;
  subtitle?: unknown;
  quantity?: unknown;
  total?: unknown;
  unit_price?: unknown;
  thumbnail?: unknown;
}

interface RawOrder {
  display_id?: unknown;
  created_at?: unknown;
  status?: unknown;
  payment_status?: unknown;
  fulfillment_status?: unknown;
  currency_code?: unknown;
  total?: unknown;
  subtotal?: unknown;
  shipping_total?: unknown;
  tax_total?: unknown;
  discount_total?: unknown;
  items?: RawOrderItem[] | null;
}

function mapOrder(order: RawOrder): AccountOrder {
  const items = (order.items ?? []).map((item) => ({
    title:
      stringOrNull(item.product_title) ??
      stringOrNull(item.title) ??
      "Item",
    variantTitle:
      stringOrNull(item.variant_title) ?? stringOrNull(item.subtitle),
    quantity:
      typeof item.quantity === "number" && Number.isFinite(item.quantity)
        ? item.quantity
        : 1,
    total: finiteNumber(item.total ?? item.unit_price),
    thumbnail: stringOrNull(item.thumbnail),
  }));
  return {
    displayId:
      order.display_id === null || order.display_id === undefined
        ? null
        : String(order.display_id),
    createdAt: isoOrNull(order.created_at),
    status: stringOrNull(order.status) ?? "pending",
    paymentStatus: stringOrNull(order.payment_status),
    fulfillmentStatus: stringOrNull(order.fulfillment_status),
    currencyCode: (
      stringOrNull(order.currency_code) ?? "usd"
    ).toLowerCase(),
    total: finiteNumber(order.total),
    subtotal: finiteNumber(order.subtotal),
    shippingTotal: finiteNumber(order.shipping_total),
    taxTotal: finiteNumber(order.tax_total),
    discountTotal: finiteNumber(order.discount_total),
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    items,
  };
}

export async function loadAccountOrders(
  account: Account,
): Promise<AccountOrdersView> {
  const config = medusaConfig();
  if (!config) {
    return {
      configured: false,
      orders: [],
      count: 0,
      limit: 10,
      offset: 0,
    };
  }

  try {
    const response = await requestAccountResource<{
      orders?: RawOrder[];
      count?: unknown;
      limit?: unknown;
      offset?: unknown;
    }>(config, "/store/account/orders", account, { limit: 10, offset: 0 });
    const orders = (response.orders ?? []).map(mapOrder);
    return {
      configured: true,
      orders,
      count: Math.round(finiteNumber(response.count)),
      limit: Math.round(finiteNumber(response.limit)) || 10,
      offset: Math.round(finiteNumber(response.offset)),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadAccountOrders" },
    });
    console.error("medusa: failed to load account orders", error);
    return {
      configured: true,
      orders: [],
      count: 0,
      limit: 10,
      offset: 0,
      error: "Your orders could not be loaded right now.",
    };
  }
}

interface RawSubscriptionPlan {
  tier?: unknown;
  title?: unknown;
  handle?: unknown;
  description?: unknown;
  features?: unknown;
  product_id?: unknown;
  variant_id?: unknown;
  variant_title?: unknown;
  price?: unknown;
  currency_code?: unknown;
  available?: unknown;
}

interface RawAccountSubscription {
  id?: unknown;
  reference?: unknown;
  status?: unknown;
  tier?: unknown;
  product_title?: unknown;
  variant_title?: unknown;
  price?: unknown;
  currency_code?: unknown;
  interval_label?: unknown;
  created_at?: unknown;
  started_at?: unknown;
  next_renewal_at?: unknown;
  last_renewal_at?: unknown;
  paused_at?: unknown;
  cancelled_at?: unknown;
  cancel_effective_at?: unknown;
  skip_next_cycle?: unknown;
  is_trial?: unknown;
  trial_ends_at?: unknown;
  funding?: { type?: unknown; method_id?: unknown } | null;
  scheduled_plan?: { tier?: unknown; title?: unknown; effective_at?: unknown } | null;
  payment_recovery?: {
    state?: unknown;
    retry_eligible?: unknown;
    attempt_count?: unknown;
    max_attempts?: unknown;
    next_retry_at?: unknown;
    last_error_code?: unknown;
    last_error_message?: unknown;
  } | null;
}

interface RawSubscriptionStoreCreditAccount {
  id?: unknown;
  currency_code?: unknown;
  balance?: unknown;
}

interface RawSubscriptionCard {
  id?: unknown;
  brand?: unknown;
  last4?: unknown;
  exp_month?: unknown;
  exp_year?: unknown;
  is_default?: unknown;
}

interface RawSubscriptionOverview {
  plans?: RawSubscriptionPlan[];
  subscriptions?: RawAccountSubscription[];
  store_credit_accounts?: RawSubscriptionStoreCreditAccount[];
  cards?: RawSubscriptionCard[];
  currency_code?: unknown;
  payment_providers?: { store_credit?: unknown; card?: unknown } | null;
}

function subscriptionTier(value: unknown): SubscriptionTier | null {
  return value === "base" || value === "pro" || value === "max" ? value : null;
}

function fundingType(value: unknown): SubscriptionFundingType | null {
  return value === "store_credit" || value === "card" || value === "other"
    ? value
    : null;
}

function mapSubscriptionPlan(raw: RawSubscriptionPlan): SubscriptionPlan | null {
  const tier = subscriptionTier(raw.tier);
  if (!tier) return null;
  const features = Array.isArray(raw.features)
    ? raw.features
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
    : [];
  return {
    tier,
    title: stringOrNull(raw.title) ?? tier,
    handle: stringOrNull(raw.handle) ?? tier,
    description: stringOrNull(raw.description),
    features,
    productId: stringOrNull(raw.product_id),
    variantId: stringOrNull(raw.variant_id),
    variantTitle: stringOrNull(raw.variant_title),
    price: optionalNumber(raw.price),
    currencyCode: (stringOrNull(raw.currency_code) ?? "usd").toLowerCase(),
    intervalLabel: "Month",
    available: raw.available === true,
  };
}

function mapSubscriptionRecovery(
  raw: RawAccountSubscription["payment_recovery"],
): SubscriptionPaymentRecovery | null {
  if (!raw) return null;
  const state = stringOrNull(raw.state);
  if (!state) return null;
  return {
    state,
    retryEligible: raw.retry_eligible === true,
    attemptCount: Math.round(finiteNumber(raw.attempt_count)),
    maxAttempts: Math.round(finiteNumber(raw.max_attempts)),
    nextRetryAt: isoOrNull(raw.next_retry_at),
    lastErrorCode: stringOrNull(raw.last_error_code),
    lastErrorMessage: stringOrNull(raw.last_error_message),
  };
}

function mapSubscription(raw: RawAccountSubscription): AccountSubscription | null {
  const id = stringOrNull(raw.id);
  if (!id) return null;
  return {
    id,
    reference: stringOrNull(raw.reference) ?? "Subscription",
    status: stringOrNull(raw.status) ?? "active",
    tier: subscriptionTier(raw.tier),
    productTitle: stringOrNull(raw.product_title) ?? "Subscription",
    variantTitle: stringOrNull(raw.variant_title),
    price: optionalNumber(raw.price),
    currencyCode: stringOrNull(raw.currency_code)?.toLowerCase() ?? null,
    intervalLabel: stringOrNull(raw.interval_label) ?? "Every month",
    createdAt: isoOrNull(raw.created_at),
    startedAt: isoOrNull(raw.started_at),
    nextRenewalAt: isoOrNull(raw.next_renewal_at),
    lastRenewalAt: isoOrNull(raw.last_renewal_at),
    pausedAt: isoOrNull(raw.paused_at),
    cancelledAt: isoOrNull(raw.cancelled_at),
    cancelEffectiveAt: isoOrNull(raw.cancel_effective_at),
    skipNextCycle: raw.skip_next_cycle === true,
    isTrial: raw.is_trial === true,
    trialEndsAt: isoOrNull(raw.trial_ends_at),
    funding: {
      type: fundingType(raw.funding?.type),
      methodId: stringOrNull(raw.funding?.method_id),
    },
    scheduledPlan: raw.scheduled_plan
      ? {
          tier: subscriptionTier(raw.scheduled_plan.tier),
          title: stringOrNull(raw.scheduled_plan.title),
          effectiveAt: isoOrNull(raw.scheduled_plan.effective_at),
        }
      : null,
    paymentRecovery: mapSubscriptionRecovery(raw.payment_recovery),
  };
}

function mapSubscriptionOverview(
  raw: RawSubscriptionOverview,
): AccountSubscriptionOverview {
  const plans = (raw.plans ?? [])
    .map(mapSubscriptionPlan)
    .filter((plan): plan is SubscriptionPlan => plan !== null);
  const subscriptions = (raw.subscriptions ?? [])
    .map(mapSubscription)
    .filter((subscription): subscription is AccountSubscription => subscription !== null);
  const storeCreditAccounts: AccountSubscriptionStoreCredit[] = (
    raw.store_credit_accounts ?? []
  )
    .map((account) => {
      const id = stringOrNull(account.id);
      if (!id) return null;
      return {
        id,
        currencyCode: (stringOrNull(account.currency_code) ?? "usd").toLowerCase(),
        balance: finiteNumber(account.balance),
      };
    })
    .filter((account): account is AccountSubscriptionStoreCredit => account !== null);
  const cards: AccountSubscriptionCard[] = (raw.cards ?? [])
    .map((card) => {
      const id = stringOrNull(card.id);
      if (!id) return null;
      return {
        id,
        brand: stringOrNull(card.brand) ?? "card",
        last4: stringOrNull(card.last4),
        expMonth: optionalNumber(card.exp_month),
        expYear: optionalNumber(card.exp_year),
        isDefault: card.is_default === true,
      };
    })
    .filter((card): card is AccountSubscriptionCard => card !== null);

  return {
    configured: true,
    plans,
    subscriptions,
    storeCreditAccounts,
    cards,
    currencyCode: (stringOrNull(raw.currency_code) ?? "usd").toLowerCase(),
    paymentProviders: {
      storeCredit: raw.payment_providers?.store_credit === true,
      card: raw.payment_providers?.card === true,
    },
  };
}

function emptySubscriptionOverview(
  configured: boolean,
  error?: string,
): AccountSubscriptionOverview {
  return {
    configured,
    plans: [],
    subscriptions: [],
    storeCreditAccounts: [],
    cards: [],
    currencyCode: "usd",
    paymentProviders: { storeCredit: false, card: false },
    ...(error ? { error } : {}),
  };
}

async function fetchSubscriptionOverview(
  account: AccountIdentity,
  config: MedusaConfig,
): Promise<AccountSubscriptionOverview> {
  const { customerId } = await accountCustomerContext(account, config);
  const response = await requestAccountResource<RawSubscriptionOverview>(
    config,
    "/store/account/subscriptions",
    account,
    { customerId },
    15_000,
  );
  return mapSubscriptionOverview(response);
}

async function loadSubscriptionOverviewFor(
  account: AccountIdentity,
  operation: string,
): Promise<AccountSubscriptionOverview> {
  const config = medusaConfig();
  if (!config) return emptySubscriptionOverview(false);

  try {
    return await fetchSubscriptionOverview(account, config);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation },
    });
    console.error("medusa: failed to load subscription overview", error);
    return emptySubscriptionOverview(
      true,
      "Your subscriptions could not be loaded right now.",
    );
  }
}

export async function loadSubscriptionOverview(
  account: Account,
): Promise<AccountSubscriptionOverview> {
  return loadSubscriptionOverviewFor(account, "loadSubscriptionOverview");
}

/**
 * Subscription snapshot for a Better Auth identity that is not the current
 * request's session (Discord Linked Roles callback/sync).
 */
export async function loadSubscriptionOverviewForIdentity(
  identity: AccountIdentity,
): Promise<AccountSubscriptionOverview> {
  return loadSubscriptionOverviewFor(identity, "loadSubscriptionOverviewForIdentity");
}

async function runSubscriptionMutation(
  account: Account,
  path: AccountEndpoint,
  payload: Record<string, unknown> = {},
): Promise<AccountSubscriptionOverview> {
  const config = requireMedusaConfig();
  const { customerId } = await accountCustomerContext(account, config);
  // Subscription checkout runs several Medusa workflows (cart, payment
  // session, order, subscription record, renewal cycle). On production those
  // can take longer than 30 seconds, so allow up to Cloudflare's 100-second
  // proxy window minus a safety margin.
  await requestAccountResource(
    config,
    path,
    account,
    { customerId, ...payload },
    90_000,
  );
  return await fetchSubscriptionOverview(account, config);
}

function subscriptionPath(subscriptionId: string, action: string): AccountEndpoint {
  const id = subscriptionId.trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new Error("Invalid subscription.");
  }
  return `/store/account/subscriptions/${id}/${action}` as AccountEndpoint;
}

export async function checkoutAccountSubscription(
  account: Account,
  input: {
    plan: SubscriptionTier;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, "/store/account/subscriptions/checkout", {
    plan: input.plan,
    funding: input.funding,
    payment_method_id: input.paymentMethodId ?? null,
  });
}

export async function pauseAccountSubscription(
  account: Account,
  subscriptionId: string,
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(subscriptionId, "pause"));
}

export async function resumeAccountSubscription(
  account: Account,
  subscriptionId: string,
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(subscriptionId, "resume"));
}

export async function cancelAccountSubscription(
  account: Account,
  subscriptionId: string,
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(subscriptionId, "cancel"));
}

export async function changeAccountSubscriptionPlan(
  account: Account,
  input: {
    subscriptionId: string;
    plan: SubscriptionTier;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(input.subscriptionId, "plan"), {
    plan: input.plan,
    funding: input.funding,
    payment_method_id: input.paymentMethodId ?? null,
  });
}

export async function changeAccountSubscriptionFunding(
  account: Account,
  input: {
    subscriptionId: string;
    funding: "store_credit" | "card";
    paymentMethodId?: string | null;
  },
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(input.subscriptionId, "funding"), {
    funding: input.funding,
    payment_method_id: input.paymentMethodId ?? null,
  });
}

export async function retryAccountSubscriptionPayment(
  account: Account,
  subscriptionId: string,
): Promise<AccountSubscriptionOverview> {
  return runSubscriptionMutation(account, subscriptionPath(subscriptionId, "retry-payment"));
}

interface RawGiftCard {
  code?: unknown;
  value?: unknown;
  currency_code?: unknown;
  status?: unknown;
  expires_at?: unknown;
  note?: unknown;
  created_at?: unknown;
}

function mapGiftCard(giftCard: RawGiftCard): AccountGiftCard {
  return {
    code: stringOrNull(giftCard.code) ?? "",
    value: finiteNumber(giftCard.value),
    currencyCode: (
      stringOrNull(giftCard.currency_code) ?? "usd"
    ).toLowerCase(),
    status: stringOrNull(giftCard.status) ?? "pending",
    expiresAt: isoOrNull(giftCard.expires_at),
    note: stringOrNull(giftCard.note),
    createdAt: isoOrNull(giftCard.created_at),
  };
}

export async function loadAccountGiftCards(
  account: Account,
): Promise<AccountGiftCardsView> {
  const config = medusaConfig();
  if (!config) return { configured: false, giftCards: [] };

  try {
    const response = await requestAccountResource<{
      gift_cards?: RawGiftCard[];
    }>(config, "/store/account/gift-cards", account);
    return {
      configured: true,
      giftCards: (response.gift_cards ?? []).map(mapGiftCard),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadAccountGiftCards" },
    });
    console.error("medusa: failed to load account gift cards", error);
    return {
      configured: true,
      giftCards: [],
      error: "Your gift cards could not be loaded right now.",
    };
  }
}

interface RawAddress {
  id?: unknown;
  address_name?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  company?: unknown;
  address_1?: unknown;
  address_2?: unknown;
  city?: unknown;
  province?: unknown;
  postal_code?: unknown;
  country_code?: unknown;
  phone?: unknown;
  is_default_shipping?: unknown;
  is_default_billing?: unknown;
}

function mapAddress(address: RawAddress): AccountAddress {
  return {
    id: stringOrNull(address.id) ?? "",
    label: stringOrNull(address.address_name),
    firstName: stringOrNull(address.first_name),
    lastName: stringOrNull(address.last_name),
    company: stringOrNull(address.company),
    line1: stringOrNull(address.address_1),
    line2: stringOrNull(address.address_2),
    city: stringOrNull(address.city),
    province: stringOrNull(address.province),
    postalCode: stringOrNull(address.postal_code),
    countryCode: stringOrNull(address.country_code),
    phone: stringOrNull(address.phone),
    isDefaultShipping: address.is_default_shipping === true,
    isDefaultBilling: address.is_default_billing === true,
  };
}

function trimOrNull(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function rawAddressInput(
  input: AccountAddressInput,
): Record<string, unknown> {
  return {
    address_name: trimOrNull(input.label),
    first_name: input.firstName?.trim() || null,
    last_name: input.lastName?.trim() || null,
    company: trimOrNull(input.company),
    address_1: input.line1.trim(),
    address_2: trimOrNull(input.line2),
    city: input.city.trim(),
    province: trimOrNull(input.province),
    postal_code: trimOrNull(input.postalCode),
    country_code: input.countryCode.trim().toLowerCase(),
    phone: trimOrNull(input.phone),
    is_default_shipping: input.isDefaultShipping,
    is_default_billing: input.isDefaultBilling,
  };
}

function mapAddressesResponse(response: {
  addresses?: RawAddress[];
}): AccountAddressesView {
  return {
    configured: true,
    addresses: (response.addresses ?? []).map(mapAddress),
  };
}

export async function loadAccountAddresses(
  account: Account,
): Promise<AccountAddressesView> {
  const config = medusaConfig();
  if (!config) return { configured: false, addresses: [] };

  try {
    if (!env.ACCOUNT_API_SECRET) {
      throw new Error("The account service is not configured yet.");
    }
    const { customerId } = await accountCustomerContext(account, config);
    const response = await requestAccountResource<{
      addresses?: RawAddress[];
    }>(config, "/store/account/addresses", account, { customerId });
    return mapAddressesResponse(response);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadAccountAddresses" },
    });
    console.error("medusa: failed to load account addresses", error);
    return {
      configured: true,
      addresses: [],
      error: "Your addresses could not be loaded right now.",
    };
  }
}

async function addressMutation(
  account: Account,
  path: AccountEndpoint,
  payload: Record<string, unknown>,
  operation: string,
): Promise<AccountAddressesView> {
  if (!env.ACCOUNT_API_SECRET) {
    throw new Error("The account service is not configured yet.");
  }
  const { config, customerId } = await accountCustomerContext(account);
  try {
    const response = await requestAccountResource<{
      addresses?: RawAddress[];
    }>(config, path, account, { customerId, ...payload });
    return mapAddressesResponse(response);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation },
    });
    console.error(`medusa: ${operation} failed`, error);
    throw error instanceof Error
      ? error
      : new Error("Your address could not be saved.");
  }
}

export async function createAccountAddress(
  account: Account,
  input: AccountAddressInput,
): Promise<AccountAddressesView> {
  return addressMutation(
    account,
    "/store/account/addresses/create",
    rawAddressInput(input),
    "createAccountAddress",
  );
}

export async function updateAccountAddress(
  account: Account,
  addressId: string,
  input: AccountAddressInput,
): Promise<AccountAddressesView> {
  return addressMutation(
    account,
    "/store/account/addresses/update",
    { address_id: addressId, ...rawAddressInput(input) },
    "updateAccountAddress",
  );
}

export async function deleteAccountAddress(
  account: Account,
  addressId: string,
): Promise<AccountAddressesView> {
  return addressMutation(
    account,
    "/store/account/addresses/delete",
    { address_id: addressId },
    "deleteAccountAddress",
  );
}

interface RawPaymentMethod {
  id?: unknown;
  type?: unknown;
  brand?: unknown;
  last4?: unknown;
  exp_month?: unknown;
  exp_year?: unknown;
  holder_name?: unknown;
  cashtag?: unknown;
  is_default?: unknown;
  created_at?: unknown;
}

interface RawPaymentMethodsResponse {
  enabled?: unknown;
  payment_methods?: RawPaymentMethod[];
}

function mapPaymentMethod(method: RawPaymentMethod): AccountPaymentMethod {
  return {
    id: stringOrNull(method.id) ?? "",
    type: stringOrNull(method.type) ?? "card",
    brand: stringOrNull(method.brand) ?? "card",
    last4: stringOrNull(method.last4),
    expMonth: optionalNumber(method.exp_month),
    expYear: optionalNumber(method.exp_year),
    holderName: stringOrNull(method.holder_name),
    cashtag: stringOrNull(method.cashtag),
    isDefault: method.is_default === true,
    createdAt: isoOrNull(method.created_at),
  };
}

function mapPaymentMethodsResponse(
  response: RawPaymentMethodsResponse,
): AccountPaymentMethodsView {
  return {
    configured: true,
    enabled: response.enabled === true,
    paymentMethods: (response.payment_methods ?? []).map(mapPaymentMethod),
  };
}

function paymentMethodsUnavailable(error: string): AccountPaymentMethodsView {
  // `enabled` means "Stripe is configured server-side", which is unknown when
  // the read failed — report disabled so the add-method controls don't offer
  // a flow that may not exist.
  return { configured: true, enabled: false, paymentMethods: [], error };
}

export async function loadAccountPaymentMethods(
  account: Account,
): Promise<AccountPaymentMethodsView> {
  const config = medusaConfig();
  if (!config) {
    return { configured: false, enabled: false, paymentMethods: [] };
  }

  try {
    if (!env.ACCOUNT_API_SECRET) {
      throw new Error("The account service is not configured yet.");
    }
    const { customerId } = await accountCustomerContext(account, config);
    const response = await requestAccountResource<RawPaymentMethodsResponse>(
      config,
      "/store/account/payment-methods",
      account,
      { customerId },
    );
    return mapPaymentMethodsResponse(response);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "loadAccountPaymentMethods" },
    });
    console.error("medusa: failed to load account payment methods", error);
    return paymentMethodsUnavailable(
      "Your payment methods could not be loaded right now.",
    );
  }
}

async function paymentMethodMutation(
  account: Account,
  path: AccountEndpoint,
  payload: Record<string, unknown>,
  operation: string,
): Promise<AccountPaymentMethodsView> {
  if (!env.ACCOUNT_API_SECRET) {
    throw new Error("The account service is not configured yet.");
  }
  const { config, customerId } = await accountCustomerContext(account);
  try {
    const response = await requestAccountResource<RawPaymentMethodsResponse>(
      config,
      path,
      account,
      { customerId, ...payload },
    );
    return mapPaymentMethodsResponse(response);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation },
    });
    console.error(`medusa: ${operation} failed`, error);
    throw error instanceof Error
      ? error
      : new Error("Your payment method could not be updated.");
  }
}

export async function createAccountPaymentMethodSetup(
  account: Account,
  paymentMethodType: AccountPaymentMethodSetupType,
): Promise<{ clientSecret: string }> {
  if (!env.ACCOUNT_API_SECRET) {
    throw new Error("The account service is not configured yet.");
  }
  const { config, customerId } = await accountCustomerContext(account);
  try {
    const response = await requestAccountResource<{
      client_secret?: unknown;
    }>(
      config,
      "/store/account/payment-methods/setup-intent",
      account,
      { customerId, payment_method_type: paymentMethodType },
    );
    const clientSecret = stringOrNull(response.client_secret);
    if (!clientSecret) {
      throw new Error("Payment method setup did not return a client secret.");
    }
    return { clientSecret };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "medusa", operation: "createAccountPaymentMethodSetup" },
    });
    console.error("medusa: createAccountPaymentMethodSetup failed", error);
    throw error instanceof Error
      ? error
      : new Error("Payment method setup could not be started.");
  }
}

export async function deleteAccountPaymentMethod(
  account: Account,
  paymentMethodId: string,
): Promise<AccountPaymentMethodsView> {
  return paymentMethodMutation(
    account,
    "/store/account/payment-methods/delete",
    { payment_method_id: paymentMethodId },
    "deleteAccountPaymentMethod",
  );
}

export async function setDefaultAccountPaymentMethod(
  account: Account,
  paymentMethodId: string,
): Promise<AccountPaymentMethodsView> {
  return paymentMethodMutation(
    account,
    "/store/account/payment-methods/default",
    { payment_method_id: paymentMethodId },
    "setDefaultAccountPaymentMethod",
  );
}
