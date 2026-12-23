// Minimal typing for the Node compat AsyncLocalStorage used to scope metrics
// buffers to one Worker request (nodejs_compat is enabled in wrangler.jsonc).
declare module "node:async_hooks" {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
