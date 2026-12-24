import * as Sentry from "@sentry/node";
import { registerOtel } from "@medusajs/medusa";
import { resourceFromAttributes } from "@medusajs/framework/opentelemetry/resources";
import { trace } from "@medusajs/framework/opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

import {
  redactSensitive,
  startBetterStackTelemetry,
} from "./src/lib/betterstack";
import { installConsoleLogBridge } from "./src/lib/log-store";

// Loaded automatically by `medusa start` / `medusa develop` (see
// node_modules/@medusajs/medusa/dist/commands/start.js). Medusa's OpenTelemetry
// traces (HTTP, workflows, query, db, cache) are exported to the Better Stack
// OTLP source; the Sentry-compatible Node SDK reports unhandled errors to
// Better Stack Error tracking and links them to the active OTel trace.
export function register() {
  installConsoleLogBridge();
  const dsn = process.env.BETTERSTACK_DSN?.trim();
  const endpoint = process.env.BETTERSTACK_OTEL_ENDPOINT?.trim().replace(/\/+$/, "");
  const token = process.env.BETTERSTACK_OTEL_TOKEN?.trim();
  const environment =
    process.env.BETTERSTACK_ENVIRONMENT?.trim() ||
    process.env.NODE_ENV ||
    "development";
  const release = process.env.BETTERSTACK_RELEASE?.trim();

  if (endpoint && token) {
    registerOtel({
      serviceName: "acw-medusa",
      resource: resourceFromAttributes({
        "service.name": "acw-medusa",
        "service.namespace": "acw-rest",
        "deployment.environment.name": environment,
        ...(release ? { "service.version": release } : {}),
      }),
      exporter: new OTLPTraceExporter({
        url: `${endpoint}/v1/traces`,
        headers: { Authorization: `Bearer ${token}` },
      }),
      instrument: {
        http: true,
        workflows: true,
        query: true,
        db: true,
        cache: true,
      },
    });
  }

  if (dsn) {
    Sentry.init({
      dsn,
      environment,
      ...(release ? { release } : {}),
      initialScope: { tags: { surface: "medusa" } },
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
        const span = trace.getActiveSpan();
        if (span) {
          const context = span.spanContext();
          if (context.traceId && context.spanId) {
            scrubbed.contexts = {
              ...scrubbed.contexts,
              trace: {
                trace_id: context.traceId,
                span_id: context.spanId,
              },
            };
          }
        }
        return scrubbed;
      },
    });
  }

  startBetterStackTelemetry();
}
