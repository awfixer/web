import { tracing } from "cloudflare:workers";

export interface TracingSpanLike {
  setAttribute(key: string, value: string | number | boolean): unknown;
  setAttributes(
    attributes: Record<string, string | number | boolean | undefined>,
  ): unknown;
}

export interface WorkerTraceContext {
  traceId: string;
  spanId: string;
}

const EMPTY_TRACE_ID = "0".repeat(32);
const EMPTY_SPAN_ID = "0".repeat(16);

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

export function currentTraceparent(): string | undefined {
  const context = currentTraceContext();
  return context ? `00-${context.traceId}-${context.spanId}-01` : undefined;
}

export function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  callback: (span: TracingSpanLike) => T,
): T {
  return tracing.enterSpan(name, (span) => {
    span.setAttributes(attributes);
    return callback(span);
  });
}
