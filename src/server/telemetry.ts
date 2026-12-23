import "server-only";

import { env } from "virtual:solid-env/server";

import { betterStackEnvironmentName } from "./environment";
import {
  encodeMetricsRequest,
  type AttributeValue,
  type OtlpMetric,
} from "./otlp-metrics";

export type MetricKind = "count" | "distribution" | "gauge";

export interface MetricAttributes {
  [key: string]: string | number | boolean | undefined;
}

export interface MetricSample {
  kind: MetricKind;
  name: string;
  value: number;
  attributes: Record<string, string | number | boolean>;
  unit?: string;
}

const DEFAULT_HISTOGRAM_BOUNDS = [
  1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
];

const samples: MetricSample[] = [];
const MAX_BUFFERED_SAMPLES = 1024;
let windowStartedAt: number | undefined;

function pushSample(sample: MetricSample): void {
  if (samples.length === 0) windowStartedAt = Date.now();
  if (samples.length >= MAX_BUFFERED_SAMPLES) samples.shift();
  samples.push(sample);
}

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

function environmentName(): string {
  return betterStackEnvironmentName(
    env.BETTERSTACK_ENVIRONMENT,
    env.BETTER_AUTH_URL,
  );
}

function serviceRelease(): string {
  return typeof __APP_RELEASE__ === "string" ? __APP_RELEASE__ : "unknown";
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

function toAttributes(
  attributes: Record<string, string | number | boolean>,
): Record<string, AttributeValue> {
  return { ...attributes };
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
  const gauges = new Map<
    string,
    {
      name: string;
      unit?: string;
      attributes: Record<string, string | number | boolean>;
      value: number;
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
    } else if (sample.kind === "gauge") {
      gauges.set(key, {
        name: sample.name,
        unit: sample.unit,
        attributes: sample.attributes,
        value: sample.value,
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
      attributes: toAttributes(count.attributes),
      value: count.total,
    });
  }
  for (const gauge of gauges.values()) {
    metrics.push({
      kind: "gauge",
      name: gauge.name,
      unit: gauge.unit ?? "1",
      attributes: toAttributes(gauge.attributes),
      value: gauge.value,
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
      attributes: toAttributes(histogram.attributes),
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

/**
 * Builds an OTLP/protobuf metrics export request from raw samples. Counters
 * are delta sums, distributions are OTLP histograms, and gauges keep the
 * latest value. Only low-cardinality attributes recorded by callers are sent.
 */
export function buildMetricsPayload(
  rawSamples: readonly MetricSample[],
  timestamp = Date.now(),
  startTimestamp = timestamp,
): Uint8Array {
  return encodeMetricsRequest({
    resource: {
      "service.name": "acwrest",
      "service.namespace": "acw-rest",
      "deployment.environment.name": environmentName(),
      "service.version": serviceRelease(),
    },
    scope: { name: "acwrest", version: serviceRelease() },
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
  if (!Number.isFinite(value)) return;
  pushSample({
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
  if (!Number.isFinite(value)) return;
  pushSample({
    kind: "distribution",
    name,
    value,
    attributes: cleanAttributes(attributes),
    unit,
  });
}

export function recordGauge(
  name: string,
  value: number,
  attributes?: MetricAttributes,
  unit = "1",
): void {
  if (!Number.isFinite(value)) return;
  pushSample({
    kind: "gauge",
    name,
    value,
    attributes: cleanAttributes(attributes),
    unit,
  });
}

/**
 * Drains the metric buffer and sends one OTLP/protobuf request to Better Stack.
 * Returns the in-flight request promise (or undefined when there is nothing to
 * send) so Worker handlers can pass it to `ctx.waitUntil`.
 *
 * The buffer is drained before the endpoint/token check: when telemetry is
 * unconfigured this makes the call a silent, network-free reset — which is
 * exactly how the tests clear the buffer (there is deliberately no test-only
 * "erase metrics" helper that production could call by mistake).
 */
export function flushTelemetry(
  fetchImpl: typeof fetch = fetch,
): Promise<void> | undefined {
  if (samples.length === 0) return undefined;
  const drained = samples.splice(0, samples.length);
  const startedAt = windowStartedAt;
  windowStartedAt = undefined;
  const endpoint = env.BETTERSTACK_OTEL_ENDPOINT?.replace(/\/+$/, "");
  const token = env.BETTERSTACK_OTEL_TOKEN;
  if (!endpoint || !token) return undefined;

  const timestamp = Date.now();
  const body = buildMetricsPayload(drained, timestamp, startedAt ?? timestamp);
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

