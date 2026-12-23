import { afterEach, describe, expect, it, vi } from "vitest";
import {
  flushMetrics,
  recordCount,
  recordDistribution,
  withTelemetry,
} from "../src/telemetry";
import {
  attributeMap,
  decodeFields,
  doubleFromFixed64,
  fieldsFor,
  fixed64Value,
  messageFields,
} from "./otlp-decode";

const env = {
  BETTERSTACK_OTEL_ENDPOINT: "https://s123.us-west-2a.betterstackdata.com/",
  BETTERSTACK_OTEL_TOKEN: "edge-source-token",
  BETTERSTACK_ENVIRONMENT: "test",
  CF_VERSION_METADATA: { id: "ver-1" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

interface DecodedMetric {
  name: string;
  unit?: string;
  kind: "sum" | "histogram";
  point: ReturnType<typeof decodeFields>;
}

function decodeRequest(body: Uint8Array): {
  resource: Record<string, unknown>;
  metrics: DecodedMetric[];
} {
  const request = decodeFields(body);
  const resourceMetrics = messageFields(request, 1)[0] ?? [];
  const resource = messageFields(resourceMetrics, 1)[0] ?? [];
  const scopeMetrics = messageFields(resourceMetrics, 2)[0] ?? [];
  const metricMessages = messageFields(scopeMetrics, 2);
  const metrics = metricMessages.map((metric) => {
    const sum = messageFields(metric, 7)[0];
    const histogram = messageFields(metric, 9)[0];
    const container = sum ?? histogram ?? [];
    return {
      name: new TextDecoder().decode(
        fieldsFor(metric, 1)[0]?.value as Uint8Array,
      ),
      unit: new TextDecoder().decode(
        fieldsFor(metric, 3)[0]?.value as Uint8Array,
      ),
      kind: sum ? "sum" : "histogram",
      point: messageFields(container, 1)[0] ?? [],
    } as DecodedMetric;
  });
  return { resource: attributeMap(resource), metrics };
}

describe("edge telemetry metrics", () => {
  it("buffers per-request metrics and flushes OTLP protobuf via waitUntil", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const waitUntil: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        waitUntil.push(promise);
      },
    };

    const result = await withTelemetry(env, ctx, async () => {
      recordCount("discord.interactions", 1, { outcome: "pong" });
      recordDistribution(
        "discord.interaction.duration",
        12,
        { outcome: "pong" },
        "millisecond",
      );
      return "handled";
    });

    expect(result).toBe("handled");
    expect(waitUntil).toHaveLength(1);
    await Promise.all(waitUntil);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://s123.us-west-2a.betterstackdata.com/v1/metrics");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer edge-source-token",
    );
    expect(new Headers(init.headers).get("content-type")).toBe(
      "application/x-protobuf",
    );

    const decoded = decodeRequest(init.body as Uint8Array);
    expect(decoded.resource["service.name"]).toBe("kingdombot-edge");
    expect(decoded.resource["service.version"]).toBe("ver-1");

    const count = decoded.metrics.find((m) => m.name === "discord.interactions");
    expect(count?.kind).toBe("sum");
    expect(doubleFromFixed64(fieldsFor(count?.point ?? [], 4)[0])).toBe(1);
    expect(
      fixed64Value(fieldsFor(count?.point ?? [], 3)[0]) -
        fixed64Value(fieldsFor(count?.point ?? [], 2)[0]),
    ).toBeGreaterThanOrEqual(1_000_000n);
    expect(attributeMap(count?.point ?? [], 7)).toEqual({ outcome: "pong" });

    const duration = decoded.metrics.find(
      (m) => m.name === "discord.interaction.duration",
    );
    expect(duration?.kind).toBe("histogram");
    expect(duration?.unit).toBe("millisecond");
    expect(
      fixed64Value(fieldsFor(duration?.point ?? [], 3)[0]) -
        fixed64Value(fieldsFor(duration?.point ?? [], 2)[0]),
    ).toBeGreaterThanOrEqual(1_000_000n);
    expect(fixed64Value(fieldsFor(duration?.point ?? [], 4)[0])).toBe(1n);
    expect(doubleFromFixed64(fieldsFor(duration?.point ?? [], 5)[0])).toBe(12);
  });

  it("does not record metrics outside a request or without configuration", async () => {
    recordCount("outside.request", 1);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await withTelemetry({}, undefined, async () => {
      recordCount("discord.interactions", 1);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(flushMetrics({}, [])).toBeUndefined();
  });
});
