import type { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows";

export default async function deleteAllProducts({
  container,
}: {
  container: MedusaContainer;
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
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

  logger.info(`Deleting ${ids.length} product(s) from Medusa...`);
  for (let index = 0; index < ids.length; index += 50) {
    await deleteProductsWorkflow(container).run({
      input: { ids: ids.slice(index, index + 50) },
    });
  }
  logger.info(`Deleted ${ids.length} product(s) from Medusa.`);
}
