import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const insertCalls: { url: string; values: unknown[] }[] = [];

vi.mock("@neondatabase/serverless", () => ({
  neon: (url: string) =>
    async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      insertCalls.push({ url, values });
      return [];
    },
}));

import {
  insertAppLog,
  installConsoleLogBridge,
  recordRequestLog,
  withLogContext,
} from "./log-store";

const originalLog = console.log;
let savedLogsUrl: string | undefined;

beforeEach(() => {
  saveLogsUrl();
  insertCalls.length = 0;
  process.env.LOGS_DATABASE_URL = "postgresql://u:p@example.test/logs";
  process.env.BETTERSTACK_ENVIRONMENT = "test";
});

function saveLogsUrl() {
  if (!savedLogsUrl && "LOGS_DATABASE_URL" in process.env) {
    savedLogsUrl = process.env.LOGS_DATABASE_URL;
  }
}

afterEach(() => {
  console.log = originalLog;
  if (savedLogsUrl === undefined) delete process.env.LOGS_DATABASE_URL;
  else process.env.LOGS_DATABASE_URL = savedLogsUrl;
  savedLogsUrl = undefined;
  vi.restoreAllMocks();
});

describe("raw log store", () => {
  it("inserts filtered fields and request context into app_logs", async () => {
    await insertAppLog({
      level: "error",
      message: "request failed",
      fields: {
        token: "secret-token",
        apiKey: "secret-key",
        nested: { password: "pw", ok: 1 },
        error: new Error("boom"),
      },
      context: {
        service: "acwrest",
        environment: "test",
        release: "r1",
        url: "https://acw.rest/cart",
        method: "GET",
        requestId: "req-1",
        rayId: "ray-1",
        traceId: "trace-1",
      },
    });

    expect(insertCalls).toHaveLength(1);
    expect(insertCalls[0]!.url).toBe("postgresql://u:p@example.test/logs");
    const values = insertCalls[0]!.values;
    expect(values.slice(0, 5)).toEqual([
      "acwrest",
      "test",
      "r1",
      "error",
      "request failed",
    ]);
    const fields = JSON.parse(String(values[5])) as Record<string, unknown>;
    expect(fields.token).toBe("[Filtered]");
    expect(fields.apiKey).toBe("[Filtered]");
    expect(fields.nested).toEqual({ password: "[Filtered]", ok: 1 });
    expect(fields.error).toMatchObject({ name: "Error", message: "boom" });
    expect(values.slice(6)).toEqual([
      "https://acw.rest/cart",
      "GET",
      "req-1",
      "ray-1",
      "trace-1",
    ]);
  });

  it("skips inserts when LOGS_DATABASE_URL is unset", async () => {
    delete process.env.LOGS_DATABASE_URL;
    await insertAppLog({ level: "info", message: "ignored" });
    expect(insertCalls).toHaveLength(0);
  });

  it("records request summaries and keeps the insert alive via ctx.waitUntil", async () => {
    const pending: Promise<unknown>[] = [];
    recordRequestLog({
      request: new Request("https://acw.rest/shop?x=1", {
        method: "POST",
        headers: { "cf-ray": "ray-9" },
      }),
      status: 503,
      durationMs: 12,
      traceparent: "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01",
      ctx: { waitUntil: (promise) => pending.push(promise) },
    });

    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    const values = insertCalls[0]!.values;
    expect(values.slice(3, 5)).toEqual(["error", "http_request"]);
    expect(JSON.parse(String(values[5]))).toEqual({
      status: 503,
      duration_ms: 12,
      path: "/shop",
    });
    expect(values.slice(6)).toEqual([
      "https://acw.rest/shop",
      "POST",
      "ray-9",
      "ray-9",
      "0123456789abcdef0123456789abcdef",
    ]);
  });

  it("bridges console calls with the active request context", async () => {
    installConsoleLogBridge();
    const pending: Promise<unknown>[] = [];
    await withLogContext(
      {
        url: "https://acw.rest/health",
        method: "GET",
        requestId: "req-7",
        traceId: "trace-7",
      },
      { waitUntil: (promise) => pending.push(promise) },
      async () => {
        console.log("[test] hello", { count: 2, secret: "hidden" });
      },
    );

    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    const values = insertCalls[0]!.values;
    expect(values.slice(3, 5)).toEqual(["info", "[test] hello"]);
    expect(JSON.parse(String(values[5]))).toEqual({
      count: 2,
      secret: "[Filtered]",
    });
    expect(values.slice(6)).toEqual([
      "https://acw.rest/health",
      "GET",
      "req-7",
      null,
      "trace-7",
    ]);
  });
});
