import "server-only";

import {
  neon,
  type FullQueryResults,
  type HTTPQueryOptions,
  type HTTPTransactionOptions,
  type NeonQueryFunction,
  type NeonQueryFunctionInTransaction,
  type NeonQueryInTransaction,
  type NeonQueryPromise,
  type QueryRows,
} from "@neondatabase/serverless";
import { env } from "virtual:solid-env/server";

import { recordCount, recordDistribution } from "./telemetry";

const DB_SYSTEM = "postgresql";

const SQL_OPERATIONS = new Set([
  "analyze",
  "begin",
  "call",
  "commit",
  "copy",
  "create",
  "delete",
  "do",
  "drop",
  "explain",
  "grant",
  "insert",
  "release",
  "rollback",
  "savepoint",
  "select",
  "set",
  "show",
  "truncate",
  "update",
  "values",
  "with",
]);

type QueryOutcome = "ok" | "error";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Low-cardinality operation label for metrics. Reads only the first SQL
 * keyword (skipping comments and parentheses); never copies SQL text or
 * parameter values into telemetry.
 */
export function sqlOperation(sql: string): string {
  let index = 0;
  while (index < sql.length) {
    const rest = sql.slice(index);
    const whitespace = /^\s+/.exec(rest);
    if (whitespace) {
      index += whitespace[0].length;
      continue;
    }
    if (rest.startsWith("--")) {
      const newline = rest.indexOf("\n");
      if (newline === -1) return "other";
      index += newline + 1;
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/");
      if (end === -1) return "other";
      index += end + 2;
      continue;
    }
    if (rest.startsWith("(")) {
      index += 1;
      continue;
    }
    break;
  }

  const match = /^[a-z]+/i.exec(sql.slice(index));
  const word = match?.[0]?.toLowerCase();
  return word && SQL_OPERATIONS.has(word) ? word : "other";
}

function rowsFromResult(value: unknown): number | undefined {
  if (Array.isArray(value)) return value.length;
  if (!isRecord(value)) return undefined;
  if (
    typeof value.rowCount === "number" &&
    Number.isFinite(value.rowCount) &&
    value.rowCount >= 0
  ) {
    return value.rowCount;
  }
  if (Array.isArray(value.rows)) return value.rows.length;
  return undefined;
}

function rowsFromTransactionResult(value: unknown): number | undefined {
  if (!Array.isArray(value)) return rowsFromResult(value);
  let total = 0;
  for (const entry of value) {
    const rows = rowsFromResult(entry);
    if (rows === undefined) return undefined;
    total += rows;
  }
  return total;
}

function recordNeonMetrics(
  operation: string,
  startedAt: number,
  outcome: QueryOutcome,
  rows?: number,
): void {
  const durationMs = Math.max(0, performance.now() - startedAt);
  const attributes = {
    "db.system.name": DB_SYSTEM,
    "db.operation.name": operation,
    outcome,
  };

  recordCount("db.neon.queries", 1, attributes);
  recordDistribution("db.neon.query.duration", durationMs, attributes, "millisecond");
  if (outcome === "ok" && rows !== undefined) {
    recordDistribution("db.neon.query.rows", rows, {
      "db.system.name": DB_SYSTEM,
      "db.operation.name": operation,
    });
  }
}

/**
 * Times a thenable when it is awaited/called, which is when the lazy Neon
 * query promise actually performs its HTTP request.
 */
function instrumentPromise<P extends Promise<unknown>>(
  promise: P,
  operation: string,
  countRows: (value: unknown) => number | undefined,
): P {
  let instrumented: P;
  instrumented = new Proxy(promise, {
    get(target, prop) {
      if (prop === "then") {
        return (
          onFulfilled?: ((value: unknown) => unknown) | null,
          onRejected?: ((reason: unknown) => unknown) | null,
        ) => {
          const startedAt = performance.now();
          return target.then(
            (value) => {
              recordNeonMetrics(operation, startedAt, "ok", countRows(value));
              return typeof onFulfilled === "function"
                ? onFulfilled(value)
                : value;
            },
            (error: unknown) => {
              recordNeonMetrics(operation, startedAt, "error");
              if (typeof onRejected === "function") return onRejected(error);
              throw error;
            },
          );
        };
      }
      if (prop === "catch") {
        return (onRejected?: ((reason: unknown) => unknown) | null) =>
          instrumented.then(undefined, onRejected);
      }
      if (prop === "finally") {
        return (onFinally?: (() => void) | null) =>
          instrumented.then().finally(onFinally);
      }
      return Reflect.get(target, prop, target);
    },
  });
  return instrumented;
}

function instrumentRun<T>(
  run: () => Promise<T>,
  operation: string,
  countRows: (value: T) => number | undefined,
): Promise<T> {
  const startedAt = performance.now();
  return run().then(
    (value) => {
      recordNeonMetrics(operation, startedAt, "ok", countRows(value));
      return value;
    },
    (error: unknown) => {
      recordNeonMetrics(operation, startedAt, "error");
      throw error;
    },
  );
}

function firstSqlChunk(value: unknown): string {
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

/**
 * Wraps a Neon HTTP client so every query/batch records OTLP metrics
 * (count, duration, rows, errors) for the Worker's Better Stack exporter.
 * Cloudflare's native tracing captures the underlying HTTP request span.
 */
export function instrumentNeonClient<
  ArrayMode extends boolean,
  FullResults extends boolean,
>(
  client: NeonQueryFunction<ArrayMode, FullResults>,
): NeonQueryFunction<ArrayMode, FullResults> {
  return new Proxy(client, {
    apply(target, thisArg, argArray) {
      const result: unknown = Reflect.apply(target, thisArg, argArray);
      if (!(result instanceof Promise)) return result;
      return instrumentPromise(
        result,
        sqlOperation(firstSqlChunk(argArray[0])),
        rowsFromResult,
      );
    },
    get(target, prop) {
      if (prop === "query") {
        return function query<
          ArrayModeOverride extends boolean = ArrayMode,
          FullResultsOverride extends boolean = FullResults,
        >(
          queryWithPlaceholders: string,
          params?: unknown[],
          queryOpts?: HTTPQueryOptions<ArrayModeOverride, FullResultsOverride>,
        ): NeonQueryPromise<
          ArrayModeOverride,
          FullResultsOverride,
          FullResultsOverride extends true
            ? FullQueryResults<ArrayModeOverride>
            : QueryRows<ArrayModeOverride>
        > {
          return instrumentPromise(
            target.query<ArrayModeOverride, FullResultsOverride>(
              queryWithPlaceholders,
              params,
              queryOpts,
            ),
            sqlOperation(queryWithPlaceholders),
            rowsFromResult,
          );
        };
      }
      if (prop === "transaction") {
        return function transaction<
          ArrayModeOverride extends boolean = ArrayMode,
          FullResultsOverride extends boolean = FullResults,
        >(
          queriesOrFn:
            | NeonQueryPromise<ArrayMode, FullResults>[]
            | ((
                sql: NeonQueryFunctionInTransaction<
                  ArrayModeOverride,
                  FullResultsOverride
                >,
              ) => NeonQueryInTransaction[]),
          opts?: HTTPTransactionOptions<
            ArrayModeOverride,
            FullResultsOverride
          >,
        ): Promise<
          FullResultsOverride extends true
            ? FullQueryResults<ArrayModeOverride>[]
            : QueryRows<ArrayModeOverride>[]
        > {
          return instrumentRun(
            () =>
              target.transaction<ArrayModeOverride, FullResultsOverride>(
                queriesOrFn,
                opts,
              ),
            "transaction",
            rowsFromTransactionResult,
          );
        };
      }
      return Reflect.get(target, prop, target);
    },
  });
}

/**
 * The shared Neon HTTP client for the Worker's server modules. Metrics are
 * buffered and flushed to Better Stack at the end of each Worker invocation.
 */
export function createNeonClient(): NeonQueryFunction<false, false> {
  return instrumentNeonClient(neon(env.DATABASE_URL));
}
