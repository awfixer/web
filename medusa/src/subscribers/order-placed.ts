import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import * as Sentry from "@sentry/node";

import { sendOrderConfirmationWorkflow } from "../workflows/send-order-confirmation";

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  try {
    await sendOrderConfirmationWorkflow(container).run({
      input: {
        id: data.id,
      },
    });
  } catch (error) {
    // The event bus runs subscribers once (no retry); without this hook a
    // transient Resend failure means the customer never gets a receipt.
    Sentry.captureException(error, {
      tags: { area: "medusa-subscriber", operation: "order-placed" },
      extra: { order_id: data.id },
    });
    throw error;
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
};
