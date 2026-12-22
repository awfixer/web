// Cloudflare Worker Sentry options (picked up by the build-time
// `sentryCloudflareVitePlugin` wrapper in vite.config.ts). The DSN comes from
// the Worker env so local development and production can use different keys
// without baking anything into the bundle.
import { defineCloudflareOptions } from "@sentry/solid/solid2/cloudflare";

interface WorkerEnv {
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  BETTER_AUTH_URL?: string;
}

export default defineCloudflareOptions<WorkerEnv>((env) => {
  if (!env.SENTRY_DSN) return undefined;

  const environment =
    env.SENTRY_ENVIRONMENT ??
    (env.BETTER_AUTH_URL?.startsWith("https://") ? "production" : "development");

  return {
    dsn: env.SENTRY_DSN,
    environment,
    release: __APP_RELEASE__,
    initialScope: { tags: { surface: "worker" } },
    // Traces and errors are both useful while the site is low traffic.
    tracesSampleRate: 1.0,
    // SSR streams HTML; keep the HTTP server span open until the body ends.
    isStreamingResponse: (response) =>
      response.headers.get("content-type")?.startsWith("text/html")
        ? true
        : undefined,
  };
});
