import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import * as Sentry from "@sentry/node";

import {
  deleteProductFromSanity,
  isSanitySyncConfigured,
  syncProductToSanity,
} from "../lib/sanity-sync";

export default async function productSanitySyncHandler({
  event,
  container,
}: SubscriberArgs<{ id?: string }>) {
  if (!isSanitySyncConfigured()) return;
  const productId = event?.data?.id;
  if (!productId) return;

  try {
    if (event.name === "product.deleted") {
      await deleteProductFromSanity(productId);
    } else {
      await syncProductToSanity(productId, container);
    }
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
    logger.error(
      `Sanity sync failed for product ${productId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    // With no retry on the event, a brief Sanity outage leaves the mirror
    // stale until the next product event or manual backfill — at least make
    // it visible.
    Sentry.captureException(error, {
      tags: { area: "medusa-subscriber", operation: "product-sanity-sync" },
      extra: { product_id: productId, event: event.name },
    });
  }
}

export const config: SubscriberConfig = {
  event: ["product.created", "product.updated", "product.deleted"],
};
