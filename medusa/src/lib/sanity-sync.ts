import type { MedusaContainer } from "@medusajs/framework";
import type { Logger } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  QueryContext,
} from "@medusajs/framework/utils";

const SANITY_PROJECT_ID = process.env.SANITY_PROJECT_ID || "dsjkd3nk";
const SANITY_DATASET = process.env.SANITY_DATASET || "production";
const SANITY_API_VERSION = "2026-12-21";

export function sanityProductId(medusaId: string): string {
  return `medusa-product-${medusaId}`;
}

export function isSanitySyncConfigured(): boolean {
  return Boolean(process.env.SANITY_API_WRITE_TOKEN);
}

async function sanityMutate(mutations: unknown[]): Promise<boolean> {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) return false;

  const response = await fetch(
    `https://${SANITY_PROJECT_ID}.api.sanity.io/v${SANITY_API_VERSION}/data/mutate/${SANITY_DATASET}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mutations }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Sanity mutation failed (${response.status}): ${body.slice(0, 500)}`,
    );
  }
  return true;
}

async function loadProductDocument(
  productId: string,
  container: MedusaContainer,
  logger?: Logger,
) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "handle",
      "description",
      "thumbnail",
      "status",
      "metadata",
      "updated_at",
    ],
    filters: { id: productId },
  });

  const product = data[0] as
    | {
        id: string;
        title?: string | null;
        handle?: string | null;
        description?: string | null;
        thumbnail?: string | null;
        status?: string | null;
        metadata?: Record<string, unknown> | null;
        updated_at?: string | Date | null;
      }
    | undefined;
  if (!product) return null;

  let price: number | null = null;
  let currency = "usd";
  try {
    const { data: priced } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "variants.calculated_price.calculated_amount",
        "variants.calculated_price.currency_code",
      ],
      filters: { id: productId },
      context: {
        variants: {
          calculated_price: QueryContext({ currency_code: "usd" }),
        },
      },
    });
    const variants = (priced[0]?.variants ?? []) as {
      calculated_price?: {
        calculated_amount?: number | null;
        currency_code?: string | null;
      } | null;
    }[];
    const amounts = variants
      .map((variant) => variant?.calculated_price?.calculated_amount)
      .filter((amount): amount is number => typeof amount === "number");
    if (amounts.length) price = Math.min(...amounts);
    const firstCurrency = variants.find(
      (variant) => variant?.calculated_price?.currency_code,
    )?.calculated_price?.currency_code;
    if (firstCurrency) currency = firstCurrency.toLowerCase();
  } catch (error) {
    logger?.warn(
      `Sanity sync: could not load pricing for product ${productId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const metadata = product.metadata ?? {};
  const updatedAt =
    product.updated_at instanceof Date
      ? product.updated_at.toISOString()
      : product.updated_at
        ? String(product.updated_at)
        : null;

  return {
    _id: sanityProductId(product.id),
    _type: "product",
    medusaId: product.id,
    title: product.title ?? "Untitled",
    handle: product.handle ?? product.id,
    description: product.description ?? null,
    thumbnail: product.thumbnail ?? null,
    price,
    currency,
    status: product.status ?? null,
    isTestItem: metadata.test_item === true,
    medusaUpdatedAt: updatedAt,
    syncedAt: new Date().toISOString(),
  };
}

export async function syncProductToSanity(
  productId: string,
  container: MedusaContainer,
): Promise<void> {
  if (!isSanitySyncConfigured()) return;
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const document = await loadProductDocument(productId, container, logger);
  if (!document) {
    await deleteProductFromSanity(productId);
    return;
  }
  await sanityMutate([{ createOrReplace: document }]);
}

export async function deleteProductFromSanity(
  productId: string,
): Promise<void> {
  if (!isSanitySyncConfigured()) return;
  await sanityMutate([{ delete: { id: sanityProductId(productId) } }]);
}

export async function syncAllProductsToSanity(
  container: MedusaContainer,
): Promise<{ synced: number; skipped: boolean }> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  if (!isSanitySyncConfigured()) {
    logger.warn(
      "Sanity sync skipped: SANITY_API_WRITE_TOKEN is not configured.",
    );
    return { synced: 0, skipped: true };
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const ids: string[] = [];
  const take = 100;
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id"],
      pagination: { skip, take },
    });
    const batch = (data as { id: string }[]).map((product) => product.id);
    ids.push(...batch);
    if (batch.length < take) break;
  }

  for (const id of ids) {
    await syncProductToSanity(id, container);
  }
  logger.info(`Synced ${ids.length} product(s) to Sanity.`);
  return { synced: ids.length, skipped: false };
}
