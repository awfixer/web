import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import type { MedusaContainer } from "@medusajs/framework/types";
import * as Sentry from "@sentry/node";

import { sendOrderConfirmationWorkflow } from "../workflows/send-order-confirmation";

interface NotificationRow {
  id?: string;
  status?: string | null;
  resource_id?: string | null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
}

/**
 * Re-sends order confirmations whose notification failed. The workflow's
 * idempotency key (`order-placed/<order_id>`) means a retry reprocesses the
 * same failed notification row instead of creating another one, so reruns
 * converge: once a send succeeds the row flips to success and the job stops
 * seeing it.
 */
export default async function orderConfirmationRetriesJob(
  container: MedusaContainer,
) {
  const notificationService = container.resolve(Modules.NOTIFICATION);
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);

  const failedOrderIds = new Set<string>();
  for (let skip = 0; ; skip += 100) {
    const page = (await notificationService.listNotifications(
      { template: "order-placed" },
      { take: 100, skip },
    )) as NotificationRow[] | undefined;
    for (const notification of page ?? []) {
      if (notification.status === "failure" && notification.resource_id) {
        failedOrderIds.add(notification.resource_id);
      }
    }
    if (!page || page.length < 100) break;
  }
  if (!failedOrderIds.size) return;

  for (const orderId of failedOrderIds) {
    try {
      await sendOrderConfirmationWorkflow(container).run({ input: { id: orderId } });
    } catch (error) {
      logger.error(
        `order-confirmation-retries: failed for order ${orderId}: ${errorMessage(error)}`,
      );
      Sentry.captureException(error, {
        tags: { area: "medusa-job", operation: "order-confirmation-retries" },
        extra: { order_id: orderId },
      });
    }
  }
}

export const config = {
  name: "order-confirmation-retries",
  schedule: "* * * * *",
};
