import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import Medusa, { FetchError } from "@medusajs/js-sdk";
import type { HttpTypes } from "@medusajs/types";
import { env } from "virtual:solid-env/server";

import type { Account } from "../server/account";
import {
  deleteAccountCart,
  findAccountCart,
  upsertAccountCart,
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

interface MedusaConfig {
  baseUrl: string;
  publishableKey: string;
  accessClientId?: string;
  accessClientSecret?: string;
}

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
  return new Medusa({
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
  return {
    id: product.id,
    title: product.title ?? "Untitled",
    description: product.description ?? null,
    handle: product.handle ?? product.id,
    thumbnail: product.thumbnail ?? null,
    images,
    isTestItem: metadata?.test_item === true,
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
  const region = regions?.[0];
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

async function deriveCustomerPassword(account: Account): Promise<string> {
  const secret = env.MEDUSA_CUSTOMER_SECRET ?? env.BETTER_AUTH_SECRET;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`medusa-customer:v1:${account.id}`),
  );
  let binary = "";
  for (const byte of new Uint8Array(signature)) {
    binary += String.fromCharCode(byte);
  }
  const token = btoa(binary)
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
async function provisionCustomerSdk(
  account: Account,
  config: MedusaConfig,
): Promise<{ sdk: Medusa; customerId: string }> {
  const password = await deriveCustomerPassword(account);
  const sdk = createSdk(config);

  const loginExisting = async () => {
    const token = await sdk.auth.login("customer", "emailpass", {
      email: account.email,
      password,
    });
    if (typeof token !== "string") {
      throw new Error(
        "The Medusa customer account requires additional verification.",
      );
    }
    const { customer } = await sdk.store.customer.retrieve();
    return customer.id;
  };

  try {
    const customerId = await loginExisting();
    return { sdk, customerId };
  } catch (error) {
    const status = error instanceof FetchError ? error.status : undefined;
    if (status !== 400 && status !== 401) throw error;
  }

  try {
    await sdk.auth.register("customer", "emailpass", {
      email: account.email,
      password,
    });
  } catch (error) {
    // A previous attempt may have created the auth identity without the
    // customer record, or another flow registered the same email.
    const status = error instanceof FetchError ? error.status : undefined;
    if (status !== 400 && status !== 401 && status !== 409) throw error;
    const customerId = await loginExisting();
    return { sdk, customerId };
  }

  const { customer } = await sdk.store.customer.create({
    email: account.email,
    first_name: account.name.trim() || account.email,
  });

  // `register` returns a token without an actor; log in once more so the
  // token carries the new customer actor id.
  const token = await sdk.auth.login("customer", "emailpass", {
    email: account.email,
    password,
  });
  if (typeof token !== "string") {
    throw new Error(
      "The Medusa customer account requires additional verification.",
    );
  }
  return { sdk, customerId: customer.id };
}

async function ensureAccountCart(account: Account, config: MedusaConfig) {
  const existing = await findAccountCart(account.id);
  if (existing) return existing;

  const { sdk, customerId } = await provisionCustomerSdk(account, config);
  const region = await getDefaultRegion(sdk);
  const { cart } = await sdk.store.cart.create({ region_id: region.id });
  await upsertAccountCart(account.id, cart.id, customerId);

  const created = await findAccountCart(account.id);
  if (!created) throw new Error("Could not save the account cart.");
  return created;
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
