import { AsyncLocalStorage } from "node:async_hooks";
import { neon } from "@neondatabase/serverless";

import { env } from "virtual:solid-env/server";

/**
 * Raw application log sink for the central Neon `logs` database (`app_logs`).
 *
 * Every console.* call in the Worker is still emitted to stdout so Cloudflare
 * Workers Observability forwards it to Better Stack, and is also inserted into
 * Neon so logs can be queried directly with SQL. Request/scheduled contexts
 * provide url/method/trace metadata and keep inserts alive with ctx.waitUntil.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContextMeta {
  service?: string;
  environment?: string;
  release?: string;
  url?: string;
  method?: string;
  requestId?: string;
  rayId?: string;
  traceId?: string;
}

export interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface ActiveLogContext extends LogContextMeta {
  waitUntil?: WaitUntilContext;
  logging?: boolean;
}

const storage = new AsyncLocalStorage<ActiveLogContext>();
const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;
const MAX_MESSAGE_LENGTH = 8000;
const MAX_FIELDS_JSON_LENGTH = 16000;

let installed = false;

function logDatabaseUrl(): string | undefined {
  return env.LOGS_DATABASE_URL?.trim() || undefined;
}

function releaseString(): string | undefined {
  const release = (globalThis as { __APP_RELEASE__?: unknown }).__APP_RELEASE__;
  if (typeof release === "string" && release) return release;
  const version = env.BETTERSTACK_ENVIRONMENT;
  return version ? `acwrest-${version}` : undefined;
}

function defaultContext(): ActiveLogContext {
  return {
    service: "acwrest",
    environment: env.BETTERSTACK_ENVIRONMENT || "development",
    release: releaseString(),
  };
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function serializeValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return String(value);
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.slice(0, 50).map((entry) => serializeValue(entry, seen));
    }
    const result: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value)) {
      if (count >= 80) break;
      count += 1;
      result[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[Filtered]"
        : serializeValue(entry, seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

function safeJson(value: unknown): string {
  try {
    return truncate(JSON.stringify(serializeValue(value)), MAX_FIELDS_JSON_LENGTH);
  } catch {
    return "{}";
  }
}

function consolePayload(
  level: LogLevel,
  args: unknown[],
): { message: string; fields: Record<string, unknown> } {
  let message = "";
  let fields: Record<string, unknown> = {};

  if (typeof args[0] === "string") {
    message = args[0];
    if (args.length === 2 && args[1] && typeof args[1] === "object") {
      const second = serializeValue(args[1]);
      fields = second && typeof second === "object" && !Array.isArray(second)
        ? (second as Record<string, unknown>)
        : { detail: second };
    } else if (args.length > 1) {
      fields.args = args.slice(1).map((arg) => serializeValue(arg));
    }
  } else if (args.length > 0) {
    message = String(truncate(String((args[0] as { message?: unknown })?.message ?? args[0]), MAX_MESSAGE_LENGTH));
    if (args.length > 1) {
      fields.args = args.slice(1).map((arg) => serializeValue(arg));
    }
  } else {
    message = `console.${level}`;
  }

  if (!message) message = `console.${level}`;
  return { message: truncate(message, MAX_MESSAGE_LENGTH), fields };
}

export async function insertAppLog(input: {
  level: LogLevel;
  message: string;
  fields?: Record<string, unknown>;
  context?: LogContextMeta;
}): Promise<void> {
  const url = logDatabaseUrl();
  if (!url) return;
  const current = storage.getStore();
  // A console call made from inside the sink itself (e.g. a driver warning
  // during an insert) must not start another insert.
  if (current?.logging) return;
  const context = { ...defaultContext(), ...input.context };
  const base = current ?? defaultContext();
  await storage.run({ ...base, ...context, logging: true }, async () => {
    try {
      const sql = neon(url);
      await sql`
        INSERT INTO app_logs
          (service, environment, release, level, message, fields, url, method, request_id, ray_id, trace_id)
        VALUES
          (${context.service ?? "acwrest"},
           ${context.environment ?? "development"},
           ${context.release ?? null},
           ${input.level},
           ${truncate(input.message, MAX_MESSAGE_LENGTH)},
           ${safeJson(input.fields ?? {})}::jsonb,
           ${context.url ?? null},
           ${context.method ?? null},
           ${context.requestId ?? null},
           ${context.rayId ?? null},
           ${context.traceId ?? null})
      `;
    } catch {
      // Logging must never break request handling.
    }
  });
}

function captureConsole(level: LogLevel, args: unknown[]): void {
  const context = storage.getStore();
  const { message, fields } = consolePayload(level, args);
  const promise = insertAppLog({
    level,
    message,
    fields,
    context: context
      ? {
          service: context.service,
          environment: context.environment,
          release: context.release,
          url: context.url,
          method: context.method,
          requestId: context.requestId,
          rayId: context.rayId,
          traceId: context.traceId,
        }
      : undefined,
  });
  if (context?.waitUntil) {
    context.waitUntil.waitUntil(promise);
  }
}

/** Patches console.* once so every Worker log also lands in the logs DB. */
export function installConsoleLogBridge(): void {
  if (installed) return;
  installed = true;
  const original = {
    debug: console.debug.bind(console),
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };

  console.debug = (...args: unknown[]) => {
    original.debug(...args);
    captureConsole("debug", args);
  };
  console.log = (...args: unknown[]) => {
    original.log(...args);
    captureConsole("info", args);
  };
  console.info = (...args: unknown[]) => {
    original.info(...args);
    captureConsole("info", args);
  };
  console.warn = (...args: unknown[]) => {
    original.warn(...args);
    captureConsole("warn", args);
  };
  console.error = (...args: unknown[]) => {
    original.error(...args);
    captureConsole("error", args);
  };
}

export function withLogContext<T>(
  meta: LogContextMeta,
  ctx: WaitUntilContext | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  return storage.run({ ...defaultContext(), ...meta, waitUntil: ctx }, fn);
}

/** Logs one Worker HTTP request summary to the raw logs database. */
export function recordRequestLog(input: {
  request: Request;
  status: number;
  durationMs: number;
  traceparent?: string | null;
  ctx?: WaitUntilContext;
}): void {
  const url = new URL(input.request.url);
  const traceId = input.traceparent?.split("-")[1];
  const rayId = input.request.headers.get("cf-ray") ?? undefined;
  const context = {
    ...defaultContext(),
    url: `${url.origin}${url.pathname}`,
    method: input.request.method,
    requestId: rayId,
    rayId,
    traceId,
  };
  const promise = insertAppLog({
    level: input.status >= 500 ? "error" : input.status >= 400 ? "warn" : "info",
    message: "http_request",
    fields: {
      status: input.status,
      duration_ms: input.durationMs,
      path: url.pathname,
    },
    context,
  });
  input.ctx?.waitUntil(promise);
}
