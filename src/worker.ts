/// <reference types="@solidjs/vite-plugin/virtual-modules" />
import solidHandler from "virtual:solid-ssr-handler";
import { env } from "virtual:solid-env/server";
import * as Sentry from "@sentry/solid/solid2";

import { enterWorkerSpan, currentTraceparent } from "./server/cloudflare";
import { pingHeartbeat } from "./server/heartbeat";
import { runAuthMaintenance } from "./server/auth-maintenance";
import { syncAllDiscordRoleConnections } from "./server/discord-role";
import { runSupportEmailPoll } from "./server/support-inbound";
import { flushTelemetry } from "./server/telemetry";

interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

function scheduleMetricsFlush(ctx?: WorkerExecutionContext): void {
  const pending = flushTelemetry();
  if (pending && ctx) ctx.waitUntil(pending);
}

export default {
  async fetch(
    request: Request,
    _env: unknown,
    ctx?: WorkerExecutionContext,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await solidHandler.fetch(request);
    } finally {
      scheduleMetricsFlush(ctx);
    }

    // Let Better Stack's browser JS tag continue the Worker's trace.
    const traceparent = currentTraceparent();
    if (
      traceparent &&
      response.headers.get("content-type")?.startsWith("text/html")
    ) {
      const headers = new Headers(response.headers);
      headers.append("server-timing", `traceparent;desc="${traceparent}"`);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
  async scheduled(
    controller: ScheduledController,
    _env: unknown,
    ctx?: WorkerExecutionContext,
  ): Promise<void> {
    try {
      const discordSyncCron = controller.cron === "*/15 * * * *";

      // Each scheduled task is isolated so one failing task can never stop the
      // others (a thrown Resend poll must not disable auth maintenance, and
      // vice versa). Every task is retried by the next matching cron run.
      // The */15 trigger skips the support poll (the every-minute trigger
      // already runs it) and runs the Discord Linked Roles reconciliation.
      if (!discordSyncCron) {
        await enterWorkerSpan("support-email-poll", async () => {
          try {
            const result = await runSupportEmailPoll(
              new Date(controller.scheduledTime),
            );
            console.log("[support-email]", {
              cron: controller.cron,
              fetched: result.fetched,
              stored: result.stored,
              skipped: result.skipped,
            });
            await pingHeartbeat(
              env.BETTERSTACK_HEARTBEAT_SUPPORT_EMAIL_POLL_URL,
            );
          } catch (error) {
            console.error("[support-email] poll failed", error);
            Sentry.captureException(error, {
              tags: { task: "support-email-poll" },
            });
          }
        });
      }

      if (discordSyncCron) {
        await enterWorkerSpan("discord-role-sync", async () => {
          try {
            const result = await syncAllDiscordRoleConnections(
              new Date(controller.scheduledTime),
            );
            console.log("[discord-role]", {
              cron: controller.cron,
              ...result,
            });
          } catch (error) {
            console.error("[discord-role] sync failed", error);
            Sentry.captureException(error, {
              tags: { task: "discord-role-sync" },
            });
          }
        });
        return;
      }

      if (controller.cron === "* * * * *") return;

      await enterWorkerSpan("auth-maintenance", async () => {
        const result = await runAuthMaintenance(
          new Date(controller.scheduledTime),
        );
        console.log("[auth-maintenance]", {
          cron: controller.cron,
          deletedUnverified: result.deletedIds.length,
          mfaRemindersSent: result.remindersSent,
        });
        await pingHeartbeat(env.BETTERSTACK_HEARTBEAT_AUTH_MAINTENANCE_URL);
      });
    } finally {
      scheduleMetricsFlush(ctx);
    }
  },
};
