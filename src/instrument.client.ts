// Browser-side Sentry setup (wired through `start.clientSetup` in
// vite.config.ts). The SDK itself is lazy-loaded by src/lib/sentry-client.ts
// so telemetry never competes with hydration; this module only installs the
// early error buffer and the load triggers.
import { env } from "virtual:solid-env/client";

import { initSentryClient } from "./lib/sentry-client";

initSentryClient({
  dsn: env.VITE_SENTRY_DSN,
  environment: import.meta.env.MODE,
  release: __APP_RELEASE__,
});
