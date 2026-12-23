import { AsyncLocalStorage } from "node:async_hooks";

import {
  encodeMetricsRequest,
  type AttributeValue,
  type OtlpMetric,
} from "./otlp-metrics";

export interface TelemetryEnv {
  BETTERSTACK_OTEL_ENDPOINT?: string;
  BETTERSTACK_OTEL_TOKEN?: string;
  BETTERSTACK_ENVIRONMENT?: string;
  CF_VERSION_METADATA?: {
    id?: string;
  };
}

interface MetricAttributes {
  [key: string]: string | number | boolean | undefined;
}

interface MetricSample {
  kind: "count" | "distribution";
  name: string;
  value: number;
  attributes: Record<string, string | number | boolean>;
  unit?: string;
}

interface BufferState {
  env: TelemetryEnv;
  samples: MetricSample[];
  startedAt: number;
}

interface WaitUntilContext {
  waitUntil(promise: Promise<unknown>): void;
}

const storage = new AsyncLocalStorage<BufferState>();
const DEFAULT_HISTOGRAM_BOUNDS = [
  1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
];

function cleanAttributes(
  attributes: MetricAttributes | undefined,
): Record<string, string | number | boolean> {
  if (!attributes) return {};
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function metricKey(sample: MetricSample): string {
  return [
    sample.kind,
    sample.name,
    sample.unit ?? "",
    JSON.stringify(
      Object.entries(sample.attributes).sort(([a], [b]) => a.localeCompare(b)),
    ),
  ].join("|");
}

function buildMetricsList(rawSamples: readonly MetricSample[]): OtlpMetric[] {
  const counts = new Map<
    string,
    {
      name: string;
      attributes: Record<string, string | number | boolean>;
      total: number;
    }
  >();
  const histograms = new Map<
    string,
    {
      name: string;
      unit?: string;
      attributes: Record<string, string | number | boolean>;
      values: number[];
    }
  >();

  for (const sample of rawSamples) {
    const key = metricKey(sample);
    if (sample.kind === "count") {
      const existing = counts.get(key);
      if (existing) existing.total += sample.value;
      else
        counts.set(key, {
          name: sample.name,
          attributes: sample.attributes,
          total: sample.value,
        });
    } else {
      const existing = histograms.get(key);
      if (existing) existing.values.push(sample.value);
      else
        histograms.set(key, {
          name: sample.name,
          unit: sample.unit,
          attributes: sample.attributes,
          values: [sample.value],
        });
    }
  }

  const metrics: OtlpMetric[] = [];
  for (const count of counts.values()) {
    metrics.push({
      kind: "count",
      name: count.name,
      unit: "1",
      attributes: { ...count.attributes },
      value: count.total,
    });
  }
  for (const histogram of histograms.values()) {
    const sorted = [...histogram.values].sort((a, b) => a - b);
    const cumulativeCounts = DEFAULT_HISTOGRAM_BOUNDS.map(
      (bound) => histogram.values.filter((value) => value <= bound).length,
    );
    const bucketCounts = cumulativeCounts.map((count, index) =>
      index === 0 ? count : count - cumulativeCounts[index - 1]!,
    );
    bucketCounts.push(
      histogram.values.length -
        (cumulativeCounts[cumulativeCounts.length - 1] ?? 0),
    );
    metrics.push({
      kind: "histogram",
      name: histogram.name,
      unit: histogram.unit ?? "1",
      attributes: { ...histogram.attributes },
      count: histogram.values.length,
      sum: histogram.values.reduce((sum, value) => sum + value, 0),
      min: sorted[0] ?? 0,
      max: sorted[sorted.length - 1] ?? 0,
      bucketCounts,
      explicitBounds: DEFAULT_HISTOGRAM_BOUNDS,
    });
  }
  return metrics;
}

export function buildMetricsPayload(
  env: TelemetryEnv,
  rawSamples: readonly MetricSample[],
  timestamp = Date.now(),
  startTimestamp = timestamp,
): Uint8Array {
  return encodeMetricsRequest({
    resource: {
      "service.name": "kingdombot-edge",
      "service.namespace": "acw-rest",
      "deployment.environment.name": env.BETTERSTACK_ENVIRONMENT ?? "production",
      "service.version": env.CF_VERSION_METADATA?.id ?? "unknown",
    } satisfies Record<string, AttributeValue>,
    scope: {
      name: "kingdombot-edge",
      version: env.CF_VERSION_METADATA?.id ?? "unknown",
    },
    metrics: buildMetricsList(rawSamples),
    timeUnixNano: BigInt(timestamp) * 1_000_000n,
    startTimeUnixNano: BigInt(startTimestamp) * 1_000_000n,
  });
}

export function recordCount(
  name: string,
  value: number,
  attributes?: MetricAttributes,
): void {
  const state = storage.getStore();
  if (!state || !Number.isFinite(value)) return;
  state.samples.push({
    kind: "count",
    name,
    value,
    attributes: cleanAttributes(attributes),
  });
}

export function recordDistribution(
  name: string,
  value: number,
  attributes?: MetricAttributes,
  unit = "1",
): void {
  const state = storage.getStore();
  if (!state || !Number.isFinite(value)) return;
  state.samples.push({
    kind: "distribution",
    name,
    value,
    attributes: cleanAttributes(attributes),
    unit,
  });
}

export function flushMetrics(
  env: TelemetryEnv,
  rawSamples: readonly MetricSample[],
  fetchImpl: typeof fetch = fetch,
  startTimestamp = Date.now(),
): Promise<void> | undefined {
  if (rawSamples.length === 0) return undefined;
  const endpoint = env.BETTERSTACK_OTEL_ENDPOINT?.replace(/\/+$/, "");
  const token = env.BETTERSTACK_OTEL_TOKEN;
  if (!endpoint || !token) return undefined;

  const timestamp = Date.now();
  const body = buildMetricsPayload(
    env,
    rawSamples,
    timestamp,
    startTimestamp,
  );
  return fetchImpl(`${endpoint}/v1/metrics`, {
    method: "POST",
    headers: {
      "content-type": "application/x-protobuf",
      authorization: `Bearer ${token}`,
    },
    body: body as unknown as BodyInit,
  })
    .then((response) => {
      if (!response.ok) {
        console.warn("[betterstack] metrics export failed", response.status);
      }
    })
    .catch((error) => {
      console.warn(
        "[betterstack] metrics export failed",
        error instanceof Error ? error.message : String(error),
      );
    });
}

/**
 * Runs one Worker request with a request-scoped metrics buffer and flushes it
 * to Better Stack through `ctx.waitUntil` after the handler settles.
 */
export function withTelemetry<T>(
  env: TelemetryEnv,
  ctx: WaitUntilContext | undefined,
  handler: () => Promise<T>,
): Promise<T> {
  const state: BufferState = { env, samples: [], startedAt: Date.now() };
  return storage.run(state, async () => {
    try {
      return await handler();
    } finally {
      const pending = flushMetrics(env, state.samples, fetch, state.startedAt);
      if (pending && ctx) ctx.waitUntil(pending);
    }
  });
}
