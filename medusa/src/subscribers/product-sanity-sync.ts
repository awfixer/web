import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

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
  }
}

export const config: SubscriberConfig = {
  event: ["product.created", "product.updated", "product.deleted"],
};
