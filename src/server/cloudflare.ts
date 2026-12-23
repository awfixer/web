import "server-only";

import { tracing, type WorkerSpan } from "cloudflare:workers";

export interface WorkerTraceContext {
  traceId: string;
  spanId: string;
}

const EMPTY_TRACE_ID = "0".repeat(32);
const EMPTY_SPAN_ID = "0".repeat(16);

/**
 * The active Cloudflare Workers trace/span id for the current invocation, or
 * undefined when observability is disabled or the request was not sampled.
 * The same ids appear in Cloudflare Workers Observability and in the OTLP
 * traces exported to Better Stack.
 */
export function currentTraceContext(): WorkerTraceContext | undefined {
  try {
    const context = tracing.getActiveSpan()?.spanContext();
    if (!context) return undefined;
    if (context.traceId === EMPTY_TRACE_ID || context.spanId === EMPTY_SPAN_ID) {
      return undefined;
    }
    return { traceId: context.traceId, spanId: context.spanId };
  } catch {
    return undefined;
  }
}

/** W3C traceparent value for the active Worker span, if tracing is active. */
export function currentTraceparent(): string | undefined {
  const context = currentTraceContext();
  return context ? `00-${context.traceId}-${context.spanId}-01` : undefined;
}

/** Creates a named Cloudflare custom span and nests it under the active span. */
export function enterWorkerSpan<T>(
  name: string,
  callback: (span: WorkerSpan) => T,
  attributes?: Record<string, string | number | boolean>,
): T {
  return tracing.enterSpan(name, (span) => {
    if (attributes) span.setAttributes(attributes);
    return callback(span);
  });
}
