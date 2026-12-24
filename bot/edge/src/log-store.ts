import { AsyncLocalStorage } from "node:async_hooks";

import { currentTraceparent } from "./tracing";

export interface LogStoreEnv {
  LOGS_DATABASE_URL?: string;
  BETTERSTACK_ENVIRONMENT?: string;
  CF_VERSION_METADATA?: {
    id?: string;
  };
}

interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface ActiveLogContext {
  env: LogStoreEnv;
  waitUntil?: WaitUntilContext;
}

type LogLevel = "debug" | "info" | "warn" | "error";

const storage = new AsyncLocalStorage<ActiveLogContext>();
const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;
const MAX_MESSAGE_LENGTH = 8000;
const MAX_FIELDS_JSON_LENGTH = 16000;

let installed = false;

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function serializeValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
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

export async function insertAppLog(
  env: LogStoreEnv,
  input: {
    level: LogLevel;
    message: string;
    fields?: Record<string, unknown>;
  },
): Promise<void> {
  const connectionString = env.LOGS_DATABASE_URL?.trim();
  if (!connectionString) return;
  try {
    const url = new URL(connectionString);
    const response = await fetch(`https://${url.host}/sql`, {
      method: "POST",
      headers: {
        "Neon-Connection-String": connectionString,
        "Neon-Raw-Text-Output": "true",
        "Neon-Array-Mode": "true",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        query:
          "INSERT INTO app_logs (service, environment, release, level, message, fields, trace_id) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)",
        params: [
          "kingdombot-edge",
          env.BETTERSTACK_ENVIRONMENT?.trim() || "production",
          env.CF_VERSION_METADATA?.id ?? null,
          input.level,
          truncate(input.message, MAX_MESSAGE_LENGTH),
          safeJson(input.fields ?? {}),
          currentTraceparent()?.split("-")[1] ?? null,
        ],
      }),
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel().catch(() => undefined);
  } catch {
    // Logging failures must never affect Discord interactions.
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
      fields =
        second && typeof second === "object" && !Array.isArray(second)
          ? (second as Record<string, unknown>)
          : { detail: second };
    } else if (args.length > 1) {
      fields.args = args.slice(1).map((arg) => serializeValue(arg));
    }
  } else if (args.length > 0) {
    message = String(args[0]);
    if (args.length > 1) fields.args = args.slice(1).map((arg) => serializeValue(arg));
  } else {
    message = `console.${level}`;
  }
  return { message: truncate(message || `console.${level}`, MAX_MESSAGE_LENGTH), fields };
}

function capture(level: LogLevel, args: unknown[]): void {
  const context = storage.getStore();
  if (!context?.env.LOGS_DATABASE_URL) return;
  const { message, fields } = consolePayload(level, args);
  const promise = insertAppLog(context.env, { level, message, fields });
  if (context.waitUntil) context.waitUntil.waitUntil(promise);
}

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
    capture("debug", args);
  };
  console.log = (...args: unknown[]) => {
    original.log(...args);
    capture("info", args);
  };
  console.info = (...args: unknown[]) => {
    original.info(...args);
    capture("info", args);
  };
  console.warn = (...args: unknown[]) => {
    original.warn(...args);
    capture("warn", args);
  };
  console.error = (...args: unknown[]) => {
    original.error(...args);
    capture("error", args);
  };
}

export function withLogContext<T>(
  env: LogStoreEnv,
  ctx: WaitUntilContext | undefined,
  handler: () => Promise<T>,
): Promise<T> {
  return storage.run({ env, waitUntil: ctx }, handler);
}
