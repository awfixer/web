// Better Stack OpenTelemetry helper for Medusa. Traces go through the
// OpenTelemetry SDK registered in instrumentation.ts; this module exports logs
// as OTLP/JSON and metrics as OTLP/protobuf, and redacts credentials from error
// events before they are sent to Better Stack Error tracking.

import {
  encodeMetricsRequest,
  type AttributeValue,
  type OtlpMetric,
} from "./otlp-metrics";
import { queueAppLog } from "./log-store";

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;

const SERVICE_NAME = "acw-medusa";
const SERVICE_NAMESPACE = "acw-rest";
const FLUSH_INTERVAL_MS = 10_000;
const MAX_BUFFERED_LOGS = 200;
const MAX_BUFFERED_METRICS = 200;
const DEFAULT_HISTOGRAM_BOUNDS = [
  1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
];

export type BetterStackLogLevel = "debug" | "info" | "warn" | "error";

interface MetricSeries {
  kind: "count" | "distribution";
  name: string;
  unit: string;
  attributes: Record<string, AttributeValue>;
  total: number;
  values: number[];
}

interface OtlpLogRecord {
  timeUnixNano: string;
  severityNumber: number;
  severityText: string;
  body: { stringValue: string };
  attributes: Array<{ key: string; value: Record<string, unknown> }>;
}

interface TelemetryConfig {
  endpoint: string;
  token: string;
  environment: string;
  release: string;
}

const logs: OtlpLogRecord[] = [];
const metrics = new Map<string, MetricSeries>();
let metricsWindowStartedAt: number | undefined;
let flushTimer: ReturnType<typeof setInterval> | undefined;

function readConfig(): TelemetryConfig | undefined {
  const endpoint = process.env.BETTERSTACK_OTEL_ENDPOINT?.trim().replace(/\/+$/, "");
  const token = process.env.BETTERSTACK_OTEL_TOKEN?.trim();
  if (!endpoint || !token) return undefined;
  return {
    endpoint,
    token,
    environment:
      process.env.BETTERSTACK_ENVIRONMENT?.trim() ||
      process.env.NODE_ENV ||
      "development",
    release: process.env.BETTERSTACK_RELEASE?.trim() || "unknown",
  };
}

/** Recursively replaces credential-like fields in an object or array. */
export function redactSensitive<T>(value: T, seen = new WeakSet<object>()): T {
  if (Array.isArray(value)) {
    return value.map((entry) => redactSensitive(entry, seen)) as T;
  }
  if (value !== null && typeof value === "object") {
    if (seen.has(value)) return "[Circular]" as T;
    seen.add(value);
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[Filtered]"
        : redactSensitive(entry, seen);
    }
    seen.delete(value);
    return result as T;
  }
  return value;
}

function cleanAttributes(
  attributes: Record<string, AttributeValue | undefined> | undefined,
): Record<string, AttributeValue> {
  if (!attributes) return {};
  const clean: Record<string, AttributeValue> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) clean[key] = value;
  }
  return clean;
}

function otlpValue(value: AttributeValue): Record<string, unknown> {
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { intValue: String(value) }
      : { doubleValue: value };
  }
  return { stringValue: value };
}

function otlpAttributes(
  attributes: Record<string, AttributeValue>,
): Array<{ key: string; value: Record<string, unknown> }> {
  return Object.entries(attributes).map(([key, value]) => ({
    key,
    value: otlpValue(value),
  }));
}

function resourceAttributes(
  config: TelemetryConfig,
): Array<{ key: string; value: Record<string, unknown> }> {
  return otlpAttributes({
    "service.name": SERVICE_NAME,
    "service.namespace": SERVICE_NAMESPACE,
    "deployment.environment.name": config.environment,
    "service.version": config.release,
  });
}

function metricKey(series: MetricSeries): string {
  return [
    series.kind,
    series.name,
    series.unit,
    JSON.stringify(
      Object.entries(series.attributes).sort(([a], [b]) => a.localeCompare(b)),
    ),
  ].join("|");
}

function severityFor(level: BetterStackLogLevel): {
  number: number;
  text: string;
} {
  switch (level) {
    case "debug":
      return { number: 5, text: "DEBUG" };
    case "warn":
      return { number: 13, text: "WARN" };
    case "error":
      return { number: 17, text: "ERROR" };
    default:
      return { number: 9, text: "INFO" };
  }
}

function ensureTimer(): void {
  if (flushTimer || !readConfig()) return;
  flushTimer = setInterval(() => {
    void flushTelemetry();
  }, FLUSH_INTERVAL_MS);
  // Never keep a short-lived script (CLI, migration) alive for telemetry.
  flushTimer.unref?.();
}

/** Starts the background log/metric flush loop when Better Stack is configured. */
export function startBetterStackTelemetry(): void {
  ensureTimer();
}

export function recordLog(
  level: BetterStackLogLevel,
  message: string,
  attributes?: Record<string, AttributeValue | undefined>,
): void {
  const clean = cleanAttributes(attributes);
  queueAppLog(level, message, clean as Record<string, unknown>);
  if (!readConfig()) return;
  const severity = severityFor(level);
  const now = String(BigInt(Date.now()) * 1_000_000n);
  logs.push({
    timeUnixNano: now,
    severityNumber: severity.number,
    severityText: severity.text,
    body: { stringValue: message },
    attributes: otlpAttributes(redactSensitive(clean)),
  });
  if (logs.length > MAX_BUFFERED_LOGS) logs.shift();
  ensureTimer();
}

export function recordCount(
  name: string,
  value: number,
  attributes?: Record<string, AttributeValue | undefined>,
): void {
  recordMetric("count", name, value, attributes, "1");
}

export function recordDistribution(
  name: string,
  value: number,
  attributes?: Record<string, AttributeValue | undefined>,
  unit = "1",
): void {
  recordMetric("distribution", name, value, attributes, unit);
}

function recordMetric(
  kind: MetricSeries["kind"],
  name: string,
  value: number,
  attributes: Record<string, AttributeValue | undefined> | undefined,
  unit: string,
): void {
  if (!Number.isFinite(value) || !readConfig()) return;
  if (metrics.size === 0) metricsWindowStartedAt = Date.now();
  const series: MetricSeries = {
    kind,
    name,
    unit,
    attributes: redactSensitive(cleanAttributes(attributes)),
    total: kind === "count" ? value : 0,
    values: kind === "distribution" ? [value] : [],
  };
  const key = metricKey(series);
  const existing = metrics.get(key);
  if (existing) {
    existing.total += value;
    if (kind === "distribution") existing.values.push(value);
  } else {
    if (metrics.size >= MAX_BUFFERED_METRICS) return;
    metrics.set(key, series);
  }
  ensureTimer();
}

function buildLogsPayload(
  config: TelemetryConfig,
  records: OtlpLogRecord[],
): Record<string, unknown> {
  return {
    resourceLogs: [
      {
        resource: { attributes: resourceAttributes(config) },
        scopeLogs: [
          {
            scope: { name: SERVICE_NAME, version: config.release },
            logRecords: records,
          },
        ],
      },
    ],
  };
}

function buildMetricsProto(
  config: TelemetryConfig,
  seriesList: MetricSeries[],
  timestamp = Date.now(),
  startTimestamp = timestamp,
): Uint8Array {
  const metrics: OtlpMetric[] = [];
  for (const series of seriesList) {
    if (series.kind === "count") {
      metrics.push({
        kind: "count",
        name: series.name,
        unit: series.unit,
        attributes: series.attributes,
        value: series.total,
      });
      continue;
    }

    const sorted = [...series.values].sort((a, b) => a - b);
    const cumulativeCounts = DEFAULT_HISTOGRAM_BOUNDS.map(
      (bound) => series.values.filter((value) => value <= bound).length,
    );
    const bucketCounts = cumulativeCounts.map((count, index) =>
      index === 0 ? count : count - cumulativeCounts[index - 1]!,
    );
    bucketCounts.push(
      series.values.length -
        (cumulativeCounts[cumulativeCounts.length - 1] ?? 0),
    );
    metrics.push({
      kind: "histogram",
      name: series.name,
      unit: series.unit,
      attributes: series.attributes,
      count: series.values.length,
      sum: series.values.reduce((sum, value) => sum + value, 0),
      min: sorted[0] ?? 0,
      max: sorted[sorted.length - 1] ?? 0,
      bucketCounts,
      explicitBounds: DEFAULT_HISTOGRAM_BOUNDS,
    });
  }

  return encodeMetricsRequest({
    resource: {
      "service.name": SERVICE_NAME,
      "service.namespace": SERVICE_NAMESPACE,
      "deployment.environment.name": config.environment,
      "service.version": config.release,
    },
    scope: { name: SERVICE_NAME, version: config.release },
    metrics,
    timeUnixNano: BigInt(timestamp) * 1_000_000n,
    startTimeUnixNano: BigInt(startTimestamp) * 1_000_000n,
  });
}

async function postOtlp(
  config: TelemetryConfig,
  signal: "logs" | "metrics",
  body: string | Uint8Array,
  contentType: string,
  fetchImpl: typeof fetch,
): Promise<void> {
  try {
    const response = await fetchImpl(`${config.endpoint}/v1/${signal}`, {
      method: "POST",
      headers: {
        "content-type": contentType,
        authorization: `Bearer ${config.token}`,
      },
      body: body as BodyInit,
    });
    if (!response.ok) {
      console.warn(`[betterstack] ${signal} export failed`, response.status);
    }
  } catch (error) {
    console.warn(
      `[betterstack] ${signal} export failed`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** Flushes buffered logs and metrics to Better Stack's OTLP endpoints. */
export async function flushTelemetry(
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const config = readConfig();
  if (!config) {
    logs.length = 0;
    metrics.clear();
    metricsWindowStartedAt = undefined;
    return;
  }
  const pendingLogs = logs.splice(0, logs.length);
  const pendingMetrics = [...metrics.values()];
  const startedAt = metricsWindowStartedAt;
  metrics.clear();
  metricsWindowStartedAt = undefined;
  const timestamp = Date.now();

  await Promise.all([
    pendingLogs.length > 0
      ? postOtlp(
          config,
          "logs",
          JSON.stringify(buildLogsPayload(config, pendingLogs)),
          "application/json",
          fetchImpl,
        )
      : Promise.resolve(),
    pendingMetrics.length > 0
      ? postOtlp(
          config,
          "metrics",
          buildMetricsProto(
            config,
            pendingMetrics,
            timestamp,
            startedAt ?? timestamp,
          ),
          "application/x-protobuf",
          fetchImpl,
        )
      : Promise.resolve(),
  ]);
}
