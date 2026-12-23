import {
  createWorkflow,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { useQueryGraphStep } from "@medusajs/medusa/core-flows";

import { sendNotificationStep } from "./steps/send-notification";

type WorkflowInput = {
  id: string;
};

export const sendOrderConfirmationWorkflow = createWorkflow(
  "send-order-confirmation",
  ({ id }: WorkflowInput) => {
    const { data: orders } = useQueryGraphStep({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "email",
        "currency_code",
        "total",
        "subtotal",
        "discount_total",
        "shipping_total",
        "tax_total",
        "items.*",
        "shipping_address.*",
        "billing_address.*",
        "customer.*",
      ],
      filters: { id },
      options: {
        throwIfKeyNotFound: true,
      },
    });

    const notification = when({ orders }, (data) => Boolean(data.orders[0]?.email)).then(() =>
      sendNotificationStep([
        {
          to: orders[0]!.email!,
          channel: "email",
          template: "order-placed",
          // One notification row per order: the module skips rows that
          // already succeeded under this key and reprocesses failed ones,
          // which is what the retry job relies on.
          idempotency_key: `order-placed/${id}`,
          resource_id: id,
          resource_type: "order",
          data: {
            order: orders[0],
          },
        },
      ]),
    );

    return new WorkflowResponse({ notification });
  },
);
