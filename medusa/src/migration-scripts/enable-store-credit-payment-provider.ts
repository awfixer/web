import { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows";

const STORE_CREDIT_PROVIDER_ID = "pp_store_credit";

/**
 * Adds the store-credit payment provider to every region. The provider is
 * always registered by `medusa-config.ts`, so this is idempotent and only
 * fills in regions that were created before it existed.
 */
export default async function enableStoreCreditPayment({
  container,
}: {
  container: MedusaContainer;
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);

  const { data: providers } = await query.graph({
    entity: "payment_provider",
    fields: ["id", "is_enabled"],
  });
  const storeCreditProvider = (
    providers as { id?: string; is_enabled?: boolean }[]
  ).find(
    (provider) =>
      provider.id === STORE_CREDIT_PROVIDER_ID &&
      provider.is_enabled !== false,
  );
  if (!storeCreditProvider) {
    logger.warn(
      `Payment provider ${STORE_CREDIT_PROVIDER_ID} is not registered yet; skipping region update.`,
    );
    return;
  }

  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "payment_providers.id"],
  });
  for (const region of regions as {
    id: string;
    name?: string;
    payment_providers?: ({ id?: string } | null)[] | null;
  }[]) {
    const current = (region.payment_providers ?? [])
      .map((provider) => provider?.id)
      .filter((id): id is string => Boolean(id));
    if (current.includes(STORE_CREDIT_PROVIDER_ID)) continue;

    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: region.id },
        update: {
          payment_providers: [...current, STORE_CREDIT_PROVIDER_ID],
        },
      },
    });
    logger.info(
      `Enabled store-credit payment provider on region "${region.name ?? region.id}".`,
    );
  }
}
