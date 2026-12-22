import { defineCliConfig } from "sanity/cli";

export default defineCliConfig({
  api: {
    projectId: "dsjkd3nk",
    dataset: "production",
  },
  server: {
    hostname: "localhost",
    port: 3333,
  },
  deployment: {
    autoUpdates: false,
  },
  // Keep the Studio bundle lean for static hosting on Cloudflare Workers.
  vite: {
    build: {
      target: "es2022",
      minify: true,
      sourcemap: false,
      cssCodeSplit: true,
      modulePreload: { polyfill: false },
      chunkSizeWarningLimit: 2000,
    },
  },
});
