import * as Sentry from "@sentry/cloudflare";
import { handleRequest, type Env } from "./app";
import { betterStackOptions } from "./betterstack";
import { withTelemetry } from "./telemetry";

export default Sentry.withSentry(
  (env: Env) => betterStackOptions(env),
  {
    async fetch(request, env, ctx) {
      return withTelemetry(env, ctx, () => handleRequest(request, env));
    },
  },
) satisfies ExportedHandler<Env>;
