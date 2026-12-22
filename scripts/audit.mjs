#!/usr/bin/env bun
// Audit the built site with axe-core (Playwright) and Lighthouse.
//
//   bun run audit              # build + axe + Lighthouse (mobile)
//   bun run audit:a11y         # build + axe only
//   bun run audit:lighthouse   # build + Lighthouse only
//   AUDIT_URL=http://localhost:4173 bun scripts/audit.mjs
//
// Environment:
//   AUDIT_URL           audit an already-running server instead of spawning preview
//   AUDIT_PORT          preview port when spawning (default 4173)
//   AUDIT_PERF_MIN      Lighthouse performance floor (default 0.75)
//   AUDIT_LCP_MS        Lighthouse mobile LCP budget (default 2500)
//   AUDIT_TBT_MS        Lighthouse mobile TBT budget (default 1500)
//   AUDIT_CLS           Lighthouse CLS budget (default 0.01)
//   AUDIT_ROUTES        comma-separated route list override
//   AUDIT_DESKTOP       "all" to run desktop Lighthouse on every route (default: / only)
//   AUDIT_DESKTOP_*     desktop perf/LCP/TBT thresholds
import { runAxeAudit } from "./audit/axe.mjs";
import { runLighthouseAudit } from "./audit/lighthouse.mjs";
import { discoverRoutes } from "./audit/routes.mjs";
import { ensureServer } from "./audit/server.mjs";

const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = onlyArg?.split("=")[1];
// Validate: a typo like --only=a11 would otherwise run nothing and report
// "Audit passed" — a false green for any budget gate built on this script.
if (only && !["a11y", "lighthouse"].includes(only)) {
  console.error(`Unknown --only value: ${only} (expected "a11y" or "lighthouse")`);
  process.exit(2);
}
const runA11y = !only || only === "a11y";
const runLighthouse = !only || only === "lighthouse";

const server = await ensureServer();
try {
  const routes = process.env.AUDIT_ROUTES
    ? process.env.AUDIT_ROUTES.split(",")
        .map((route) => route.trim())
        .filter(Boolean)
    : await discoverRoutes(server.url);

  console.log(`Auditing ${server.url} (${routes.length} routes)`);

  let passed = true;

  if (runA11y) {
    console.log("\n== Accessibility (axe-core) ==");
    const result = await runAxeAudit({ baseUrl: server.url, routes });
    passed = result.passed && passed;
  }

  if (runLighthouse) {
    console.log("\n== Lighthouse (mobile) ==");
    const result = await runLighthouseAudit({ baseUrl: server.url, routes });
    passed = result.passed && passed;
  }

  if (!passed) {
    console.error("\nAudit failed.");
    process.exitCode = 1;
  } else {
    console.log("\nAudit passed.");
  }
} finally {
  await server.stop();
}
