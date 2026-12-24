import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

import { findChrome } from "./chrome.mjs";

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve("axe-core/axe.min.js");
const ROOT = resolve(import.meta.dirname, "../..");
const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

async function runAxe(page) {
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async (tags) => {
    const result = await window.axe.run(document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations"],
    });
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      helpUrl: violation.helpUrl,
      nodes: violation.nodes.map((node) => ({
        target: node.target,
        html: node.html,
        failureSummary: node.failureSummary,
      })),
    }));
  }, AXE_TAGS);
}

async function customChecks(page) {
  return page.evaluate(() => {
    const issues = [];
    const title = document.title.trim();
    if (!title) issues.push("missing document title");
    const description = document
      .querySelector('meta[name="description"]')
      ?.getAttribute("content")
      ?.trim();
    if (!description) issues.push("missing meta description");
    if (document.documentElement.lang !== "en") {
      issues.push(`unexpected html lang "${document.documentElement.lang}"`);
    }
    const visible = (element) => {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return false;
      return element.getClientRects().length > 0;
    };
    const h1s = [...document.querySelectorAll("h1")].filter(visible);
    if (h1s.length !== 1) {
      issues.push(`expected exactly one visible h1, found ${h1s.length}`);
    }
    const mains = [...document.querySelectorAll("main")].filter(visible);
    if (mains.length !== 1) {
      issues.push(`expected exactly one main landmark, found ${mains.length}`);
    }
    const images = [...document.querySelectorAll("img")].filter(
      (img) => !img.hasAttribute("alt"),
    );
    if (images.length > 0) {
      issues.push(`${images.length} img element(s) missing alt attribute`);
    }
    const ids = new Map();
    for (const element of document.querySelectorAll("[id]")) {
      const id = element.id;
      ids.set(id, (ids.get(id) ?? 0) + 1);
    }
    for (const [id, count] of ids) {
      if (count > 1) issues.push(`duplicate id "${id}" (${count}x)`);
    }
    return issues;
  });
}

async function auditPage(page, label, runtimeErrors = []) {
  const violations = await runAxe(page);
  const checks = await customChecks(page);
  for (const error of runtimeErrors) checks.push(`runtime: ${error}`);
  return { label, violations, checks };
}

export async function runAxeAudit({ baseUrl, routes }) {
  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });

  const results = [];
  const add = (entry) => {
    results.push(entry);
    const failed = entry.violations.length > 0 || entry.checks.length > 0;
    const marker = failed ? "FAIL" : "PASS";
    console.log(
      `  ${marker} a11y ${entry.label} — ${entry.violations.length} violation(s), ${entry.checks.length} check failure(s)`,
    );
  };

  try {
    for (const theme of ["dark", "light"]) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        reducedMotion: "reduce",
      });
      if (theme === "light") {
        await context.addInitScript(() => {
          try {
            localStorage.setItem("acw-theme", "light");
          } catch {
            // Storage unavailable; the default dark theme will be audited.
          }
        });
      }
      await context.route("https://sa.spmo.tech/**", (route) => route.abort());
      await context.route("https://challenges.cloudflare.com/**", (route) =>
        route.abort(),
      );
      const page = await context.newPage();
      const runtimeErrors = [];
      page.on("pageerror", (error) => runtimeErrors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        if (text.startsWith("Failed to load resource")) return;
        runtimeErrors.push(`console: ${text}`);
      });
      for (const route of routes) {
        runtimeErrors.length = 0;
        const url = new URL(route, baseUrl).toString();
        await page.goto(url, { waitUntil: "load", timeout: 30_000 });
        await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
        add(await auditPage(page, `${theme} ${route}`, [...runtimeErrors]));
      }
      await context.close();
    }

    // Interactive states: open dialog, info pane, and auth forms.
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await context.route("https://sa.spmo.tech/**", (route) => route.abort());
    await context.route("https://challenges.cloudflare.com/**", (route) =>
      route.abort(),
    );
    const page = await context.newPage();
    const runtimeErrors = [];
    page.on("pageerror", (error) => runtimeErrors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (text.startsWith("Failed to load resource")) return;
      runtimeErrors.push(`console: ${text}`);
    });
    await page.goto(new URL("/", baseUrl).toString(), { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});

    runtimeErrors.length = 0;
    await page.getByRole("button", { name: /open menu/i }).click();
    await page.waitForSelector("dialog[open]");
    add(await auditPage(page, "dark / (nav dialog open)", [...runtimeErrors]));
    const focusInDialog = await page.evaluate(() => {
      const dialog = document.querySelector("dialog[open]");
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    if (!focusInDialog) {
      results.push({
        label: "dark / (nav dialog focus)",
        violations: [],
        checks: ["focus did not move into the open dialog"],
      });
      console.log("  FAIL a11y dark / (nav dialog focus) — focus not in dialog");
    }
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));

    await page.getByRole("button", { name: /open menu/i }).click();
    await page.waitForSelector("dialog[open]");
    await page.getByRole("button", { name: "Info", exact: true }).click();
    await page.waitForSelector(".nav-dialog.is-info");
    runtimeErrors.length = 0;
    add(await auditPage(page, "dark / (nav info pane)", [...runtimeErrors]));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));

    for (const route of ["/login", "/signup"]) {
      runtimeErrors.length = 0;
      await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "load" });
      await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
      add(await auditPage(page, `dark ${route} (form)`, [...runtimeErrors]));
    }

    // Client-side behaviour checks: SPA navigation + title/meta updates,
    // theme persistence, and route guards.
    runtimeErrors.length = 0;
    await page.goto(new URL("/", baseUrl).toString(), { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await page.getByRole("button", { name: /open menu/i }).click();
    await page.waitForSelector("dialog[open]");
    await page
      .locator("dialog[open] .nav-label", { hasText: "Curated Consumerism" })
      .click();
    await page.waitForURL("**/things");
    await page.waitForFunction(
      () => document.querySelector("h1")?.textContent === "Curated Consumerism",
    );
    const navigatedHead = await page.evaluate(() => ({
      title: document.title,
      description:
        document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "",
      dialogOpen: Boolean(document.querySelector("dialog[open]")),
    }));
    const navChecks = [];
    if (navigatedHead.title !== "Curated Consumerism - acw") {
      navChecks.push(`client navigation title was "${navigatedHead.title}"`);
    }
    if (!navigatedHead.description) navChecks.push("client navigation lost meta description");
    if (navigatedHead.dialogOpen) navChecks.push("dialog stayed open after navigation");
    if (runtimeErrors.length > 0) navChecks.push(...runtimeErrors.map((error) => `runtime: ${error}`));
    results.push({ label: "client navigation", violations: [], checks: navChecks });
    console.log(
      `  ${navChecks.length ? "FAIL" : "PASS"} a11y client navigation — ${navChecks.length} check failure(s)`,
    );

    await page.getByRole("button", { name: /toggle dark mode/i }).click();
    const lightMode = await page.evaluate(() =>
      document.documentElement.classList.contains("light-mode"),
    );
    await page.reload({ waitUntil: "load" });
    const persisted = await page.evaluate(() =>
      document.documentElement.classList.contains("light-mode"),
    );
    const themeChecks = [];
    if (!lightMode) themeChecks.push("theme toggle did not switch to light mode");
    if (!persisted) themeChecks.push("theme choice did not persist across reload");
    await page.evaluate(() => {
      try {
        localStorage.removeItem("acw-theme");
      } catch {
        // Ignore storage failures.
      }
    });
    results.push({ label: "theme toggle", violations: [], checks: themeChecks });
    console.log(
      `  ${themeChecks.length ? "FAIL" : "PASS"} a11y theme toggle — ${themeChecks.length} check failure(s)`,
    );

    const redirectChecks = [];
    for (const [path, destination] of [
      ["/account", "/dash"],
      ["/cart", "/login"],
      ["/support", "/login"],
    ]) {
      const response = await fetch(new URL(path, baseUrl), { redirect: "manual" });
      const location = response.headers.get("location") ?? "";
      if (response.status < 300 || response.status >= 400) {
        redirectChecks.push(`${path} answered ${response.status}, expected a redirect`);
      } else if (!location.includes(destination)) {
        redirectChecks.push(`${path} redirected to "${location}", expected ${destination}`);
      }
    }
    results.push({ label: "route guards", violations: [], checks: redirectChecks });
    console.log(
      `  ${redirectChecks.length ? "FAIL" : "PASS"} a11y route guards — ${redirectChecks.length} check failure(s)`,
    );

    runtimeErrors.length = 0;
    const notFoundResponse = await page.goto(new URL("/nope", baseUrl).toString(), {
      waitUntil: "load",
    });
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    const notFound = await auditPage(page, "dark /nope (404)", [...runtimeErrors]);
    if (notFoundResponse?.status() !== 404) {
      notFound.checks.push(`404 route answered ${notFoundResponse?.status()}`);
    }
    add(notFound);
    await context.close();
  } finally {
    await browser.close();
  }

  const failures = results.filter(
    (entry) => entry.violations.length > 0 || entry.checks.length > 0,
  );
  mkdirSync(resolve(ROOT, "audit-results"), { recursive: true });
  writeFileSync(
    resolve(ROOT, "audit-results/a11y.json"),
    JSON.stringify({ baseUrl, results }, null, 2),
  );

  if (failures.length > 0) {
    console.error("\nAccessibility failures:");
    for (const failure of failures) {
      console.error(`\n[${failure.label}]`);
      for (const check of failure.checks) console.error(`  check: ${check}`);
      for (const violation of failure.violations) {
        console.error(
          `  ${violation.id} (${violation.impact}): ${violation.help} — ${violation.helpUrl}`,
        );
        for (const node of violation.nodes.slice(0, 5)) {
          console.error(`    ${node.target.join(" ")}`);
          console.error(`      ${node.html.slice(0, 220)}`);
          if (node.failureSummary) {
            console.error(
              `      ${node.failureSummary.replace(/\n/g, "\n      ").slice(0, 400)}`,
            );
          }
        }
      }
    }
    return { passed: false, results };
  }

  console.log(`\nAxe: ${results.length} page/state audits passed.`);
  return { passed: true, results };
}
