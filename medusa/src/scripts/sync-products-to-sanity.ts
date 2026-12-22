import type { MedusaContainer } from "@medusajs/framework";

import { syncAllProductsToSanity } from "../lib/sanity-sync";

export default async function syncProductsToSanity({
  container,
}: {
  container: MedusaContainer;
}) {
  await syncAllProductsToSanity(container);
}
