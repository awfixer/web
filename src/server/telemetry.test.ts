import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  attributeMap,
  decodeFields,
  doubleFromFixed64,
  fieldsFor,
  fixed64Value,
  messageFields,
} from "../test/otlp-decode";
import { flushTelemetry, recordCount, recordDistribution, recordGauge } from "./telemetry";

const ENV_KEYS = [
  "BETTERSTACK_OTEL_ENDPOINT",
  "BETTERSTACK_OTEL_TOKEN",
  "BETTERSTACK_ENVIRONMENT",
] as const;

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  // Clear the keys first so the drain below is guaranteed network-free even
  // when the host process carries real telemetry values: flushTelemetry()
  // with nothing configured is a silent buffer reset (see flushTelemetry's
  // doc comment — there is no separate test-only reset helper).
  for (const key of ENV_KEYS) delete process.env[key];
  flushTelemetry();
  process.env.BETTERSTACK_OTEL_ENDPOINT =
    "https://s123.us-west-2a.betterstackdata.com/";
  process.env.BETTERSTACK_OTEL_TOKEN = "test-source-token";
  process.env.BETTERSTACK_ENVIRONMENT = "test";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  // Env is restored (unset here), so this drains leftovers without sending.
  flushTelemetry();
  vi.restoreAllMocks();
});

interface DecodedMetric {
  name: string;
  unit?: string;
  kind: "sum" | "gauge" | "histogram";
  fields: ReturnType<typeof decodeFields>;
}

function decodeRequest(body: Uint8Array): {
  resource: Record<string, unknown>;
  metrics: DecodedMetric[];
  timestamp: bigint;
} {
  const request = decodeFields(body);
  const resourceMetrics = messageFields(request, 1)[0] ?? [];
  const resource = messageFields(resourceMetrics, 1)[0] ?? [];
  const scopeMetrics = messageFields(resourceMetrics, 2)[0] ?? [];
  const metricMessages = messageFields(scopeMetrics, 2);
  const metrics = metricMessages.map((metric) => {
    const sum = messageFields(metric, 7)[0];
    const gauge = messageFields(metric, 5)[0];
    const histogram = messageFields(metric, 9)[0];
    const fields = sum ?? gauge ?? histogram ?? [];
    const dataPointContainer =
      fields.length > 0 ? fields : [];
    const dataPoints = messageFields(dataPointContainer, 1)[0] ?? [];
    return {
      name: new TextDecoder().decode(
        fieldsFor(metric, 1)[0]?.value as Uint8Array,
      ),
      unit: new TextDecoder().decode(
        fieldsFor(metric, 3)[0]?.value as Uint8Array,
      ),
      kind: sum ? "sum" : gauge ? "gauge" : "histogram",
      fields: dataPoints,
    } as DecodedMetric;
  });
  return {
    resource: attributeMap(resource),
    metrics,
    timestamp: fixed64Value(fieldsFor(metrics[0]?.fields ?? [], 3)[0]),
  };
}

describe("OTLP metrics export", () => {
  it("posts OTLP protobuf counts, histograms, and gauges to the metrics endpoint", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    recordCount("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "select",
      outcome: "ok",
    });
    recordCount("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "select",
      outcome: "ok",
    });
    recordDistribution(
      "db.neon.query.duration",
      12.5,
      { outcome: "ok" },
      "millisecond",
    );
    recordGauge("worker.queue.depth", 4, { queue: "support" });

    await flushTelemetry(fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      "https://s123.us-west-2a.betterstackdata.com/v1/metrics",
    );
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer test-source-token",
    );
    expect(new Headers(init.headers).get("content-type")).toBe(
      "application/x-protobuf",
    );

    const decoded = decodeRequest(init.body as Uint8Array);
    expect(decoded.resource["service.name"]).toBe("acwrest");
    expect(decoded.resource["deployment.environment.name"]).toBe("test");
    expect(decoded.timestamp).toBeGreaterThan(0n);

    const count = decoded.metrics.find((metric) => metric.name === "db.neon.queries");
    expect(count?.kind).toBe("sum");
    expect(count?.unit).toBe("1");
    expect(doubleFromFixed64(fieldsFor(count?.fields ?? [], 4)[0])).toBe(2);
    expect(
      fixed64Value(fieldsFor(count?.fields ?? [], 3)[0]) -
        fixed64Value(fieldsFor(count?.fields ?? [], 2)[0]),
    ).toBeGreaterThanOrEqual(1_000_000n);
    expect(attributeMap(count?.fields ?? [], 7)).toMatchObject({
      "db.operation.name": "select",
      outcome: "ok",
    });

    const histogram = decoded.metrics.find(
      (metric) => metric.name === "db.neon.query.duration",
    );
    expect(histogram?.kind).toBe("histogram");
    expect(histogram?.unit).toBe("millisecond");
    expect(
      fixed64Value(fieldsFor(histogram?.fields ?? [], 3)[0]) -
        fixed64Value(fieldsFor(histogram?.fields ?? [], 2)[0]),
    ).toBeGreaterThanOrEqual(1_000_000n);
    expect(fixed64Value(fieldsFor(histogram?.fields ?? [], 4)[0])).toBe(1n);
    expect(doubleFromFixed64(fieldsFor(histogram?.fields ?? [], 5)[0])).toBe(12.5);
    expect(doubleFromFixed64(fieldsFor(histogram?.fields ?? [], 11)[0])).toBe(12.5);
    expect(doubleFromFixed64(fieldsFor(histogram?.fields ?? [], 12)[0])).toBe(12.5);
    const bucketCounts = fieldsFor(histogram?.fields ?? [], 6)[0]?.value as Uint8Array;
    expect(bucketCounts.length % 8).toBe(0);
    let totalBuckets = 0n;
    for (let offset = 0; offset < bucketCounts.length; offset += 8) {
      totalBuckets += fixed64Value({
        field: 6,
        wire: 1,
        value: bucketCounts.slice(offset, offset + 8),
      });
    }
    expect(totalBuckets).toBe(1n);
    const bounds = fieldsFor(histogram?.fields ?? [], 7)[0]?.value as Uint8Array;
    expect(bounds.length / 8).toBe(13);

    const gauge = decoded.metrics.find((metric) => metric.name === "worker.queue.depth");
    expect(gauge?.kind).toBe("gauge");
    expect(doubleFromFixed64(fieldsFor(gauge?.fields ?? [], 4)[0])).toBe(4);
  });

  it("preserves the collection window start time for delta metrics", async () => {
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(1_700_000_000_000)
      .mockReturnValueOnce(1_700_000_005_000);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    recordCount("test.window.counter", 1, { outcome: "ok" });

    await flushTelemetry(fetchMock as unknown as typeof fetch);

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    const decoded = decodeRequest(init.body as Uint8Array);
    const count = decoded.metrics[0];
    expect(fixed64Value(fieldsFor(count?.fields ?? [], 2)[0])).toBe(
      1_700_000_000_000n * 1_000_000n,
    );
    expect(fixed64Value(fieldsFor(count?.fields ?? [], 3)[0])).toBe(
      1_700_000_005_000n * 1_000_000n,
    );
    expect(now).toHaveBeenCalledTimes(2);
  });

  it("drops blank attribute values and never sends undefined", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    recordCount("test.metric", 1, { outcome: "ok", unused: undefined });

    await flushTelemetry(fetchMock as unknown as typeof fetch);
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    const decoded = decodeRequest(init.body as Uint8Array);
    expect(attributeMap(decoded.metrics[0]?.fields ?? [], 7)).toEqual({
      outcome: "ok",
    });
  });

  it("does nothing without a configured endpoint or token", async () => {
    delete process.env.BETTERSTACK_OTEL_TOKEN;
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    recordCount("test.metric", 1);

    expect(flushTelemetry(fetchMock as unknown as typeof fetch)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns undefined when there are no buffered samples", () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(flushTelemetry(fetchMock as unknown as typeof fetch)).toBeUndefined();
  });

  it("swallows export failures so requests are never affected", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    recordCount("test.metric", 1);

    await expect(
      flushTelemetry(fetchMock as unknown as typeof fetch),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      "[betterstack] metrics export failed",
      "network down",
    );
  });
});
