import { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows";

const STRIPE_PROVIDER_ID = "pp_stripe_stripe";

/**
 * Adds the Stripe payment provider to every region once it is registered and
 * enabled. No-op until STRIPE_API_KEY is configured in the Medusa environment.
 */
export default async function enableStripePayment({
  container,
}: {
  container: MedusaContainer;
}) {
  if (!process.env.STRIPE_API_KEY && !process.env.STRIPE_SECRET_KEY) return;

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);

  const { data: providers } = await query.graph({
    entity: "payment_provider",
    fields: ["id", "is_enabled"],
  });
  const stripeProvider = (providers as { id?: string; is_enabled?: boolean }[]).find(
    (provider) =>
      provider.id === STRIPE_PROVIDER_ID && provider.is_enabled !== false,
  );
  if (!stripeProvider) {
    logger.warn(
      `Payment provider ${STRIPE_PROVIDER_ID} is not registered yet; skipping region update.`,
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
    if (current.includes(STRIPE_PROVIDER_ID)) continue;

    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: region.id },
        update: {
          payment_providers: [...current, STRIPE_PROVIDER_ID],
        },
      },
    });
    logger.info(
      `Enabled Stripe payment provider on region "${region.name ?? region.id}".`,
    );
  }
}
