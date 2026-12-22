import * as Sentry from "@sentry/cloudflare";
import { handleRequest, type Env } from "./app";
import { sentryOptions } from "./sentry";

export default Sentry.withSentry(
  (env: Env) => sentryOptions(env),
  {
    async fetch(request, env, _ctx) {
      return handleRequest(request, env);
    },
  },
) satisfies ExportedHandler<Env>;
