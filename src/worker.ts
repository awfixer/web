/// <reference types="@solidjs/vite-plugin/virtual-modules" />
import solidHandler from "virtual:solid-ssr-handler";

import { runAuthMaintenance } from "./server/auth-maintenance";
import { runSupportEmailPoll } from "./server/support-inbound";

interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
}

export default {
  fetch(request: Request): Promise<Response> {
    return solidHandler.fetch(request);
  },
  async scheduled(controller: ScheduledController): Promise<void> {
    // Each scheduled task is isolated so one failing task can never stop the
    // others (a thrown Resend poll must not disable auth maintenance, and
    // vice versa). Both are retried by the next cron run.
    await runSupportEmailPoll(new Date(controller.scheduledTime))
      .then((result) => {
        console.log("[support-email]", {
          cron: controller.cron,
          fetched: result.fetched,
          stored: result.stored,
          skipped: result.skipped,
        });
      })
      .catch((error) => {
        console.error("[support-email] poll failed", error);
      });
    if (controller.cron === "* * * * *") return;
    const result = await runAuthMaintenance(new Date(controller.scheduledTime));
    console.log("[auth-maintenance]", {
      cron: controller.cron,
      deletedUnverified: result.deletedIds.length,
      mfaRemindersSent: result.remindersSent,
    });
  },
};
