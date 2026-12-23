import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^cloudflare:workers$/,
        replacement: fileURLToPath(
          new URL("./test/cloudflare-workers-stub.ts", import.meta.url),
        ),
      },
    ],
  },
});
