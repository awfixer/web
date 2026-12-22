import { defineConfig } from "cf/config";

// Assets-only Worker for the Sanity Studio. `cf deploy ./dist` uploads the
// `sanity build` output as static assets; requests never invoke Worker code
// (SPA fallbacks are served by Workers Static Assets), which keeps this
// comfortably inside the Workers free plan.
export default defineConfig({
  worker: {
    name: "acw-studio",
    compatibilityDate: "2026-12-16",
    domains: ["s.acw.rest"],
    workersDev: false,
    assets: {
      notFoundHandling: "single-page-application",
    },
  },
});
