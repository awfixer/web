import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as chromeLauncher from "chrome-launcher";
import lighthouse from "lighthouse";

import { findChrome } from "./chrome.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

// Category floors. Accessibility, best-practices, and SEO must be perfect;
// performance floors sit above the Web Vitals budgets below.
const MOBILE_THRESHOLDS = {
  performance: Number(process.env.AUDIT_PERF_MIN || 0.75),
  accessibility: 1,
  "best-practices": 1,
  seo: 1,
};
const DESKTOP_THRESHOLDS = {
  performance: Number(process.env.AUDIT_DESKTOP_PERF_MIN || 0.95),
  accessibility: 1,
  "best-practices": 1,
  seo: 1,
};

// Core Web Vitals budgets (lab, Lighthouse simulated throttling).
const MOBILE_VITALS = {
  lcpMs: Number(process.env.AUDIT_LCP_MS || 2500),
  cls: Number(process.env.AUDIT_CLS || 0.01),
  tbtMs: Number(process.env.AUDIT_TBT_MS || 1500),
};
const DESKTOP_VITALS = {
  lcpMs: Number(process.env.AUDIT_DESKTOP_LCP_MS || 1500),
  cls: Number(process.env.AUDIT_CLS || 0.01),
  tbtMs: Number(process.env.AUDIT_DESKTOP_TBT_MS || 300),
};

async function runOne(url, { chrome, formFactor }) {
  const options = {
    port: chrome.port,
    output: "json",
    logLevel: "error",
    onlyCategories: CATEGORIES,
    formFactor,
  };
  if (formFactor === "desktop") {
    options.screenEmulation = {
      mobile: false,
      width: 1350,
      height: 940,
      deviceScaleFactor: 1,
      disabled: false,
    };
    options.throttling = {
      rttMs: 40,
      throughputKbps: 10_240,
      cpuSlowdownMultiplier: 1,
      requestLatencyMs: 0,
      downloadThroughputKbps: 0,
      uploadThroughputKbps: 0,
    };
  }
  const result = await lighthouse(url, options);
  const lhr = result.lhr;
  const scores = Object.fromEntries(
    CATEGORIES.map((category) => [
      category,
      lhr.categories[category]?.score ?? 0,
    ]),
  );
  const metric = (id) => lhr.audits[id]?.numericValue ?? null;
  const metrics = {
    fcpMs: metric("first-contentful-paint"),
    lcpMs: metric("largest-contentful-paint"),
    speedIndexMs: metric("speed-index"),
    tbtMs: metric("total-blocking-time"),
    cls: metric("cumulative-layout-shift"),
    ttiMs: metric("interactive"),
  };
  const failedAudits = Object.values(lhr.audits)
    .filter(
      (audit) =>
        audit.score !== null &&
        audit.score < 1 &&
        !["informative", "notApplicable", "manual"].includes(
          audit.scoreDisplayMode,
        ),
    )
    .map((audit) => ({
      id: audit.id,
      score: audit.score,
      title: audit.title,
      displayValue: audit.displayValue ?? "",
    }));
  const layoutShifts =
    metrics.cls > 0.01
      ? (lhr.audits["layout-shifts"]?.details?.items ?? []).map((item) => ({
          score: item.score,
          selector: item.node?.selector,
          snippet: item.node?.snippet,
          path: item.node?.path,
        }))
      : [];
  return { url, scores, metrics, failedAudits, layoutShifts };
}

function evaluate(result, thresholds, vitals) {
  const scoreFailures = Object.entries(thresholds)
    .filter(([category, minimum]) => result.scores[category] < minimum)
    .map(([category, minimum]) => `${category} ${result.scores[category]} < ${minimum}`);
  const vitalFailures = [];
  // A missing metric (Lighthouse error, crashed audit) must fail the budget,
  // not silently pass it.
  if (result.metrics.lcpMs == null || result.metrics.tbtMs == null || result.metrics.cls == null) {
    vitalFailures.push("LCP/TBT/CLS metric missing from the Lighthouse report");
    return [...scoreFailures, ...vitalFailures];
  }
  if (result.metrics.cls > vitals.cls) {
    vitalFailures.push(`CLS ${result.metrics.cls.toFixed(3)} > ${vitals.cls}`);
  }
  if (result.metrics.lcpMs > vitals.lcpMs) {
    vitalFailures.push(
      `LCP ${Math.round(result.metrics.lcpMs)}ms > ${vitals.lcpMs}ms`,
    );
  }
  if (result.metrics.tbtMs > vitals.tbtMs) {
    vitalFailures.push(
      `TBT ${Math.round(result.metrics.tbtMs)}ms > ${vitals.tbtMs}ms`,
    );
  }
  return [...scoreFailures, ...vitalFailures];
}

async function runSuite({ chrome, baseUrl, routes, formFactor, thresholds, vitals }) {
  const results = [];
  let passed = true;
  for (const route of routes) {
    const url = new URL(route, baseUrl).toString();
    const result = await runOne(url, { chrome, formFactor });
    results.push({ ...result, route, formFactor });
    const failures = evaluate(result, thresholds, vitals);
    const routePassed = failures.length === 0;
    if (!routePassed) passed = false;

    console.log(
      `  ${routePassed ? "PASS" : "FAIL"} lighthouse ${formFactor} ${route} — perf ${Math.round(
        result.scores.performance * 100,
      )}, a11y ${Math.round(result.scores.accessibility * 100)}, bp ${Math.round(
        result.scores["best-practices"] * 100,
      )}, seo ${Math.round(result.scores.seo * 100)} | LCP ${Math.round(
        result.metrics.lcpMs ?? 0,
      )}ms TBT ${Math.round(result.metrics.tbtMs ?? 0)}ms CLS ${(
        result.metrics.cls ?? 0
      ).toFixed(3)}`,
    );
    if (!routePassed) {
      for (const failure of failures) console.error(`    ${failure}`);
      for (const audit of result.failedAudits.slice(0, 8)) {
        console.error(
          `    audit ${audit.id}: ${audit.title} ${audit.displayValue}`,
        );
      }
    }
  }
  return { passed, results };
}

export async function runLighthouseAudit({ baseUrl, routes }) {
  const chrome = await chromeLauncher.launch({
    chromePath: findChrome(),
    chromeFlags: [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
    ],
  });

  let passed = true;
  const results = [];
  try {
    const mobile = await runSuite({
      chrome,
      baseUrl,
      routes,
      formFactor: "mobile",
      thresholds: MOBILE_THRESHOLDS,
      vitals: MOBILE_VITALS,
    });
    passed = mobile.passed && passed;
    results.push(...mobile.results);

    const desktopRoutes =
      process.env.AUDIT_DESKTOP === "all"
        ? routes
        : process.env.AUDIT_DESKTOP === "none"
          ? []
          : ["/"];
    const desktop = await runSuite({
      chrome,
      baseUrl,
      routes: desktopRoutes,
      formFactor: "desktop",
      thresholds: DESKTOP_THRESHOLDS,
      vitals: DESKTOP_VITALS,
    });
    passed = desktop.passed && passed;
    results.push(...desktop.results);
  } finally {
    await chrome.kill();
  }

  mkdirSync(resolve(ROOT, "audit-results"), { recursive: true });
  writeFileSync(
    resolve(ROOT, "audit-results/lighthouse.json"),
    JSON.stringify(
      {
        baseUrl,
        thresholds: {
          mobile: MOBILE_THRESHOLDS,
          desktop: DESKTOP_THRESHOLDS,
        },
        vitals: { mobile: MOBILE_VITALS, desktop: DESKTOP_VITALS },
        results,
      },
      null,
      2,
    ),
  );

  return { passed, results };
}
