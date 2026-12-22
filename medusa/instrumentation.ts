import * as Sentry from "@sentry/node";
import { registerOtel } from "@medusajs/medusa";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

// Loaded automatically by `medusa start` / `medusa develop` (see
// node_modules/@medusajs/medusa/dist/commands/start.js). Medusa's OpenTelemetry
// traces (HTTP, workflows, query, db, cache) are exported to Sentry through
// its OTLP endpoint, and the Sentry Node SDK captures unhandled errors and
// links them to the active trace.
export function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;

  registerOtel({
    serviceName: "acw-medusa",
    exporter: new OTLPTraceExporter(Sentry.getOtlpTracesEndpoint(dsn)),
    instrument: {
      http: true,
      workflows: true,
      query: true,
      db: true,
      cache: true,
    },
  });

  Sentry.init({
    dsn,
    environment:
      process.env.SENTRY_ENVIRONMENT ??
      process.env.NODE_ENV ??
      "development",
    initialScope: { tags: { surface: "medusa" } },
    integrations: [Sentry.openTelemetryIntegration()],
  });
}
