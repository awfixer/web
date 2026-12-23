import type { MedusaContainer } from "@medusajs/framework";

import { seedSubscriptionPlans } from "../scripts/seed-subscription-plans";

/** Keeps the membership products and plan offers present on deploy. */
export default async function seedSubscriptionPlansMigration({
  container,
}: {
  container: MedusaContainer;
}) {
  await seedSubscriptionPlans(container);
}
