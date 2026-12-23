import type { CreateNotificationDTO } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk";

export const sendNotificationStep = createStep(
  "send-notification",
  async (data: CreateNotificationDTO[], { container }) => {
    const notificationModuleService = container.resolve(Modules.NOTIFICATION);
    // Steps run with resolved inputs (the workflow composer's tracked values
    // are proxies at definition time), so string composition happens here:
    // a notification with a resource_id but no key gets one derived from it,
    // which keeps retries idempotent without composing strings in the
    // workflow body.
    const prepared = data.map((entry) =>
      entry.idempotency_key || !entry.resource_id
        ? entry
        : { ...entry, idempotency_key: `${entry.resource_type ?? "resource"}/${entry.resource_id}` },
    );
    const notification =
      await notificationModuleService.createNotifications(prepared);
    return new StepResponse(notification);
  },
);
