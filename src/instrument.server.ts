// Cloudflare Worker Sentry-compatible error reporting for Better Stack
// (picked up by the build-time `sentryCloudflareVitePlugin` wrapper in
// vite.config.ts). It must live next to the Worker entry (`src/worker.ts`) —
// the plugin resolves `instrument.server.*` from the entry directory.
//
// Better Stack Error tracking takes Sentry SDK events; traces, logs, and
// metrics go to the Better Stack OpenTelemetry source instead (Cloudflare
// Workers observability exports logs/traces, src/server/telemetry.ts exports
// OTLP metrics).
import { defineCloudflareOptions } from "@sentry/solid/solid2/cloudflare";

import { redactSensitive } from "./lib/redact";
import { betterStackEnvironmentName } from "./server/environment";
import { currentTraceContext } from "./server/cloudflare";

interface WorkerEnv {
  BETTERSTACK_DSN?: string;
  BETTERSTACK_ENVIRONMENT?: string;
  BETTER_AUTH_URL?: string;
}

export default defineCloudflareOptions<WorkerEnv>((env) => {
  if (!env.BETTERSTACK_DSN) return undefined;

  const environment = betterStackEnvironmentName(
    env.BETTERSTACK_ENVIRONMENT,
    env.BETTER_AUTH_URL,
  );

  return {
    dsn: env.BETTERSTACK_DSN,
    environment,
    release: __APP_RELEASE__,
    initialScope: { tags: { surface: "worker" } },
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    beforeSend(event) {
      const scrubbed = redactSensitive(event);
      const trace = currentTraceContext();
      if (trace) {
        scrubbed.contexts = {
          ...scrubbed.contexts,
          trace: {
            trace_id: trace.traceId,
            span_id: trace.spanId,
          },
        };
      }
      return scrubbed;
    },
  };
});
