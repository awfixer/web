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
    // The minute schedule is best-effort; Cloudflare's every-minute cron has
    // been unreliable, so the 5-minute auth cron also polls support replies.
    const support = await runSupportEmailPoll(
      new Date(controller.scheduledTime),
    );
    console.log("[support-email]", {
      cron: controller.cron,
      fetched: support.fetched,
      stored: support.stored,
      skipped: support.skipped,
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
