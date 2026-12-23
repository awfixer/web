// Minimal typing for the Cloudflare Workers tracing API used when Sentry
// errors are correlated with Cloudflare's native OTLP traces. The full worker
// globals come from the Cloudflare runtime types generated during build.
declare module "cloudflare:workers" {
  export interface WorkerSpan {
    setAttribute(key: string, value: string | number | boolean): void;
    setAttributes(attributes: Record<string, string | number | boolean>): void;
    addEvent(name: string, attributes?: Record<string, unknown>): void;
    spanContext(): {
      traceId: string;
      spanId: string;
      traceFlags: number;
    };
    end(): void;
  }

  export const tracing: {
    getActiveSpan(): WorkerSpan | undefined;
    enterSpan<T, A extends unknown[]>(
      name: string,
      callback: (span: WorkerSpan, ...args: A) => T,
      ...args: A
    ): T;
    startActiveSpan<T, A extends unknown[]>(
      name: string,
      callback: (span: WorkerSpan, ...args: A) => T,
      ...args: A
    ): T;
  };
}
