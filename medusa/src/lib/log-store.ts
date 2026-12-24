// Raw application log sink for Medusa into the central Neon `logs` database
// (`app_logs`). Logs still go to stdout/Better Stack; this batches copies into
// Postgres so they can be queried directly with SQL.

import pg from "pg";

type LogLevel = "debug" | "info" | "warn" | "error";

interface PendingLog {
  ts: Date;
  level: LogLevel;
  message: string;
  fields: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;
const FLUSH_INTERVAL_MS = 1_000;
const MAX_BATCH = 100;
const MAX_BUFFER = 2_000;
const MAX_MESSAGE_LENGTH = 8_000;
const MAX_FIELDS_JSON_LENGTH = 16_000;

let pool: pg.Pool | undefined;
let buffer: PendingLog[] = [];
let flushTimer: ReturnType<typeof setInterval> | undefined;
let flushing = false;
let installed = false;

function databaseUrl(): string | undefined {
  return process.env.LOGS_DATABASE_URL?.trim() || undefined;
}

function environmentName(): string {
  return (
    process.env.BETTERSTACK_ENVIRONMENT?.trim() ||
    process.env.NODE_ENV?.trim() ||
    "development"
  );
}

function releaseName(): string | undefined {
  return process.env.BETTERSTACK_RELEASE?.trim() || undefined;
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

function normalizeLevel(level: string): LogLevel {
  if (level === "debug") return "debug";
  if (level === "warn" || level === "warning") return "warn";
  if (level === "error" || level === "fatal") return "error";
  return "info";
}

function getPool(): pg.Pool | undefined {
  const url = databaseUrl();
  if (!url) return undefined;
  if (!pool) {
    pool = new pg.Pool({ connectionString: url, max: 2, idleTimeoutMillis: 10_000 });
    pool.on("error", () => undefined);
  }
  return pool;
}

async function flush(): Promise<void> {
  if (flushing || buffer.length === 0) return;
  const p = getPool();
  if (!p) {
    buffer = [];
    return;
  }
  flushing = true;
  const rows = buffer.splice(0, MAX_BATCH);
  try {
    const values: unknown[] = [];
    const placeholders: string[] = [];
    rows.forEach((row, index) => {
      const base = index * 8;
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb, $${base + 8})`,
      );
      values.push(
        row.ts,
        "acw-medusa",
        environmentName(),
        releaseName() ?? null,
        row.level,
        truncate(row.message, MAX_MESSAGE_LENGTH),
        safeJson(row.fields),
        null,
      );
    });
    await p.query(
      `INSERT INTO app_logs (ts, service, environment, release, level, message, fields, trace_id) VALUES ${placeholders.join(", ")}`,
      values,
    );
  } catch {
    // Never let logging failures break the app or recurse into console.
  } finally {
    flushing = false;
  }
}

function ensureTimer(): void {
  if (flushTimer) return;
  flushTimer = setInterval(() => {
    void flush();
  }, FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
}

export function queueAppLog(
  level: LogLevel | string,
  message: string,
  fields?: Record<string, unknown> | undefined,
): void {
  if (!databaseUrl()) return;
  if (buffer.length >= MAX_BUFFER) buffer.shift();
  buffer.push({
    ts: new Date(),
    level: normalizeLevel(String(level)),
    message: message || "(empty log)",
    fields: fields ?? {},
  });
  ensureTimer();
  if (buffer.length >= MAX_BATCH) void flush();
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
    message = String(
      truncate(
        String((args[0] as { message?: unknown })?.message ?? args[0]),
        MAX_MESSAGE_LENGTH,
      ),
    );
    if (args.length > 1) fields.args = args.slice(1).map((arg) => serializeValue(arg));
  } else {
    message = `console.${level}`;
  }
  return { message: truncate(message || `console.${level}`, MAX_MESSAGE_LENGTH), fields };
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
    const { message, fields } = consolePayload("debug", args);
    queueAppLog("debug", message, fields);
  };
  console.log = (...args: unknown[]) => {
    original.log(...args);
    const { message, fields } = consolePayload("info", args);
    queueAppLog("info", message, fields);
  };
  console.info = (...args: unknown[]) => {
    original.info(...args);
    const { message, fields } = consolePayload("info", args);
    queueAppLog("info", message, fields);
  };
  console.warn = (...args: unknown[]) => {
    original.warn(...args);
    const { message, fields } = consolePayload("warn", args);
    queueAppLog("warn", message, fields);
  };
  console.error = (...args: unknown[]) => {
    original.error(...args);
    const { message, fields } = consolePayload("error", args);
    queueAppLog("error", message, fields);
  };
}
