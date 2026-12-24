import * as Sentry from "@sentry/cloudflare";
import { handleRequest, type Env } from "./app";
import { betterStackOptions } from "./betterstack";
import { installConsoleLogBridge, withLogContext } from "./log-store";
import { withTelemetry } from "./telemetry";

installConsoleLogBridge();

export default Sentry.withSentry(
  (env: Env) => betterStackOptions(env),
  {
    async fetch(request, env, ctx) {
      return withLogContext(env, ctx, () =>
        withTelemetry(env, ctx, () => handleRequest(request, env)),
      );
    },
  },
) satisfies ExportedHandler<Env>;
