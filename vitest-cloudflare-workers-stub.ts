// Test stub for Cloudflare's `cloudflare:workers` module (aliased in
// vite.config.ts's test projects). Tests run in Node/jsdom, where the Workers
// tracing runtime is unavailable.
const span = {
  setAttribute() {},
  setAttributes() {},
  addEvent() {},
  spanContext() {
    return {
      traceId: "00000000000000000000000000000000",
      spanId: "0000000000000000",
      traceFlags: 0,
    };
  },
  end() {},
};

export const tracing = {
  getActiveSpan() {
    return undefined;
  },
  enterSpan<T, A extends unknown[]>(
    _name: string,
    callback: (workerSpan: typeof span, ...args: A) => T,
    ...args: A
  ): T {
    return callback(span, ...args);
  },
  startActiveSpan<T, A extends unknown[]>(
    _name: string,
    callback: (workerSpan: typeof span, ...args: A) => T,
    ...args: A
  ): T {
    return callback(span, ...args);
  },
};
