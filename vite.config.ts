import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { routePathFromFile } from "filesystem-routing";
import { fileRoutes } from "filesystem-routing/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { sentryCloudflareVitePlugin } from "@sentry/cloudflare/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { loadEnv, type Plugin } from "vite";
import { transform as transformCss } from "lightningcss";
import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";

// Vite invokes the config function separately for the client and SSR builds,
// so a timestamp would give browser and Worker different Better Stack releases.
// Hash the source instead: stable across both builds, changes per deploy.
function sourceReleaseHash(root: string): string {
  const hash = createHash("sha256");
  const include = [
    "src",
    "content",
    "public",
    "package.json",
    "bun.lock",
    "env.ts",
    "vite.config.ts",
    "cloudflare.config.ts",
  ];
  const visit = (relative: string) => {
    const full = join(root, relative);
    let entries;
    try {
      entries = readdirSync(full, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(child);
      // Test files don't affect the deployed bundle; hashing them would
      // churn the Better Stack release name for every test edit.
      else if (entry.isFile() && !/\.test\.(ts|tsx)$/.test(entry.name)) {
        hash.update(relative);
        hash.update("\0");
        try {
          hash.update(readFileSync(join(root, child)));
        } catch {
          // Ignore unreadable files; the remaining tree still identifies the build.
        }
      }
    }
  };
  for (const entry of include) {
    const full = join(root, entry);
    try {
      readdirSync(full);
      visit(entry);
    } catch {
      try {
        hash.update(entry);
        hash.update("\0");
        hash.update(readFileSync(full));
      } catch {
        // Missing optional file.
      }
    }
  }
  return hash.digest("hex").slice(0, 12);
}

// Inline the global stylesheet and pre-paint theme bootstrap on the server
// (Document.tsx renders both into <head>, removing two render-blocking
// requests). The client gets empty strings so neither source enters the
// browser bundle; the stylesheet is minified with Lightning CSS on the way in.
function inlineDocumentAssets(): Plugin {
  const virtualId = "virtual:document-assets";
  const resolvedId = `\0${virtualId}`;
  return {
    name: "acw-inline-document-assets",
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id !== resolvedId) return;
      if (this.environment?.name !== "ssr") {
        return 'export const appCss = ""; export const themeScript = ""; export const routeCss = {};';
      }
      // Nothing else imports these files, so without watch registration a
      // dev-time edit to the global stylesheet, the theme script, or any
      // route CSS would keep the stale inlined copy until a full restart.
      this.addWatchFile(join(process.cwd(), "src/App.css"));
      this.addWatchFile(join(process.cwd(), "src/theme.js"));
      for (const file of readdirSync(join(process.cwd(), "src/styles"))) {
        if (file.endsWith(".css")) {
          this.addWatchFile(join(process.cwd(), "src/styles", file));
        }
      }
      const source = readFileSync(join(process.cwd(), "src/App.css"));
      const { code } = transformCss({
        filename: "App.css",
        code: source,
        minify: true,
      });
      const themeScript = readFileSync(
        join(process.cwd(), "src/theme.js"),
        "utf8",
      );
      const stylesDir = join(process.cwd(), "src/styles");
      const routeCss: Record<string, string> = {};
      for (const file of readdirSync(stylesDir)) {
        if (!file.endsWith(".css")) continue;
        const routeSource = readFileSync(join(stylesDir, file));
        const routeCode = transformCss({
          filename: file,
          code: routeSource,
          minify: true,
        }).code;
        routeCss[file.slice(0, -4)] = routeCode.toString();
      }
      return `export const appCss = ${JSON.stringify(code.toString())};\nexport const themeScript = ${JSON.stringify(themeScript)};\nexport const routeCss = ${JSON.stringify(routeCss)};`;
    },
  };
}

export default defineConfig(({ mode }) => {
  const isTest = mode === "test";
  const buildEnv = isTest ? {} : loadEnv(mode, process.cwd(), "");
  const appRelease =
    process.env.BETTERSTACK_RELEASE ||
    buildEnv.BETTERSTACK_RELEASE ||
    `acwrest-${sourceReleaseHash(process.cwd())}`;
  // Source map upload to Better Stack is opt-in (Sentry-style bundler plugin
  // pointed at Better Stack's source map endpoint / API token).
  const betterStackApiToken =
    process.env.BETTERSTACK_API_TOKEN || buildEnv.BETTERSTACK_API_TOKEN;
  const betterStackSourceMapsUrl =
    process.env.BETTERSTACK_SOURCEMAPS_URL ||
    buildEnv.BETTERSTACK_SOURCEMAPS_URL;
  const betterStackOrg =
    process.env.BETTERSTACK_ORG || buildEnv.BETTERSTACK_ORG || "t659609";
  const betterStackProject =
    process.env.BETTERSTACK_PROJECT || buildEnv.BETTERSTACK_PROJECT || "3015275";
  const uploadBetterStackSourceMaps = Boolean(
    betterStackApiToken && betterStackSourceMapsUrl,
  );

  return {
    define: {
      __APP_RELEASE__: JSON.stringify(appRelease),
    },
    // Turnkey streaming SSR under a third-party router: no index.html and no
    // entry files — the plugin generates the entries around src/App.tsx,
    // wrapped in src/Document.tsx. The Cloudflare Vite plugin adopts the `ssr`
    // environment and emits Build Output to .cloudflare/output/v1 for
    // `cf deploy` (see cloudflare.config.ts).
    plugins: [
      inlineDocumentAssets(),
      // Generates src/routeTree.gen.ts from src/routes; must be registered
      // before solid(). Each route's component compiles to a lazy chunk that
      // resolves at the read point during hydration (the router commits the
      // server's matches from Solid's hydration registry before rendering), so
      // no chunk-preload manifest from TanStack's start layer is needed.
      tanstackRouter({ target: "solid", autoCodeSplitting: true }),
      solid({
        start: {
          middleware: "./src/middleware.ts",
          // Per-request SSR preparation: builds this request's TanStack
          // router + Query cache and runs the loaders (see src/setup.tsx).
          // Ignored when `ssr` is false.
          serverRenderSetup: "./src/setup.tsx",
          // Browser Better Stack early error buffer; runs before hydration.
          clientSetup: "./src/instrument.client.ts",
          // Typed env is on by convention: ./env.ts is probed automatically.
          // (Set the top-level `env: false` option to opt out.)
        },
        // Set to false for a static shell + API server: pages render on the
        // client while server functions, sessions, and API routes keep working.
        ssr: true,
        // Dev-only: capture control at /__solid/diagnostics (see AGENTS.md).
        diagnostics: true,
        // The serverSetup module runs in the handler graph before any dispatch:
        // it registers the Query single-flight collector.
        serverFunctions: { serverSetup: "./src/server-config.ts" },
      }),
      // Vitest runs in Node with its own env stub; skip the Workers dev runner.
      ...(isTest
        ? []
        : [
            // Runs the SSR handler inside workerd locally and bundles the
            // Worker + static assets into Cloudflare Build Output for
            // `cf build`/`cf deploy`.
            cloudflare({ viteEnvironment: { name: "ssr" } }),
            // Wraps the Worker entry with the Sentry-compatible error SDK
            // pointed at Better Stack; options live in src/instrument.server.ts
            // (next to the entry). Build-time Neon instrumentation is off:
            // Cloudflare's native tracing exports DB/trace spans as OTLP.
            sentryCloudflareVitePlugin({ buildTimeInstrumentation: false }),
          ]),
      // API routes only — TanStack owns src/routes, so the file-system router
      // scans src/api instead and mounts every module under /api.
      fileRoutes({
        dir: "src/api",
        httpMethods: true,
        toPath: (file) => "/api" + routePathFromFile(file),
      }),
      // Source map upload is opt-in: set BETTERSTACK_API_TOKEN and
      // BETTERSTACK_SOURCEMAPS_URL (and optionally BETTERSTACK_RELEASE) at
      // build/deploy time to get readable stack traces in Better Stack.
      ...(uploadBetterStackSourceMaps
        ? [
            sentryVitePlugin({
              org: betterStackOrg,
              project: betterStackProject,
              url: betterStackSourceMapsUrl,
              authToken: betterStackApiToken,
              release: { name: appRelease },
              sourcemaps: {
                assets: "./.cloudflare/output/v1/**",
                filesToDeleteAfterUpload: [".cloudflare/output/v1/**/*.map"],
              },
              telemetry: false,
            }),
          ]
        : []),
    ],
    server: {
      // Vite rejects requests with unexpected Host headers; extra hosts come
      // from the environment (e.g. a new `cloudflared` tunnel for device
      // testing) instead of a committed URL that goes stale.
      allowedHosts: [
        "inexpensive-sense-creative-standings.trycloudflare.com",
        ...(process.env.DEV_ALLOWED_HOSTS
          ? process.env.DEV_ALLOWED_HOSTS.split(",")
          : []),
      ],
      // The Medusa backend lives in this repo and has its own dev watcher /
      // build output; keep its churn out of the storefront HMR graph.
      watch: {
        ignored: ["**/medusa/**"],
      },
      port: 3000,
    },
    test: {
      globals: false,
      setupFiles: ["./vitest-setup.ts"],
      // Two projects because they need different halves of the framework:
      // component tests run in a DOM against the browser build, server-runtime
      // tests (the session suite) run in node against the real server build.
      projects: [
        {
          extends: true,
          test: {
            name: "client",
            environment: "jsdom",
            include: ["src/**/*.test.tsx", "src/lib/**/*.test.ts"],
            alias: [
              {
                find: /^cloudflare:workers$/,
                replacement: fileURLToPath(
                  new URL("./vitest-cloudflare-workers-stub.ts", import.meta.url),
                ),
              },
            ],
            // Note: pool "vmThreads" was tried to reuse one jsdom per worker,
            // but it leaks globals between files (hibp's fetch stubs get
            // clobbered) — keep the default isolated pool.
          },
        },
        {
          extends: true,
          test: {
            name: "server",
            environment: "node",
            include: ["src/server/**/*.test.ts"],
            // Inline the framework so the aliases below decide which build
            // loads (externalized modules resolve through node instead).
            server: { deps: { inline: [/@solidjs[+/]web/] } },
            alias: [
              // The test pipeline resolves the framework's browser build even
              // in node (the client posture applies pipeline-wide), so the
              // main entry is pinned to the server build here.
              {
                find: /^@solidjs\/web$/,
                replacement: fileURLToPath(
                  new URL(
                    "./node_modules/@solidjs/web/dist/server.js",
                    import.meta.url,
                  ),
                ),
              },
              // Inlines the storage module so its own framework import goes
              // through the alias above instead of node's externalized copy.
              {
                find: /^@solidjs\/web\/storage$/,
                replacement: fileURLToPath(
                  new URL(
                    "./node_modules/@solidjs/web/storage/dist/storage.js",
                    import.meta.url,
                  ),
                ),
              },
              // Tests run outside the turnkey server: the plugin's env module
              // is stubbed with the same contract (live process.env reads).
              {
                find: "virtual:solid-env/server",
                replacement: fileURLToPath(
                  new URL("./vitest-env-server-stub.ts", import.meta.url),
                ),
              },
              {
                find: /^cloudflare:workers$/,
                replacement: fileURLToPath(
                  new URL("./vitest-cloudflare-workers-stub.ts", import.meta.url),
                ),
              },
            ],
          },
        },
      ],
    },
    build: {
      target: "esnext",
      assetsInlineLimit: 0,
      ...(uploadBetterStackSourceMaps ? { sourcemap: "hidden" as const } : {}),
    },
  };
});
