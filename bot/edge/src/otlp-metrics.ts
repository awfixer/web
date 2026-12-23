// Minimal OTLP/protobuf encoder for metrics. Better Stack's OTLP/JSON metrics
// path can drop metric names for millisecond-precision timestamps, and its
// delta sum ingestion drops points with too-short start/end windows. OTLP
// protobuf is the protocol Better Stack recommends and the one official
// OpenTelemetry SDKs use.
//
// This file is byte-identical across the three deployables that export OTLP
// metrics (site Worker `src/server/otlp-metrics.ts`, bot edge Worker
// `bot/edge/src/otlp-metrics.ts`, Medusa `medusa/src/lib/otlp-metrics.ts`);
// there is no shared package, so edits must be mirrored to all three.
// `src/server/otlp-metrics-sync.test.ts` fails when the copies drift.

const encoder = new TextEncoder();

export type AttributeValue = string | number | boolean;

export type OtlpMetric =
  | {
      kind: "count";
      name: string;
      unit?: string;
      attributes: Record<string, AttributeValue>;
      value: number;
    }
  | {
      kind: "gauge";
      name: string;
      unit?: string;
      attributes: Record<string, AttributeValue>;
      value: number;
    }
  | {
      kind: "histogram";
      name: string;
      unit?: string;
      attributes: Record<string, AttributeValue>;
      count: number;
      sum: number;
      min: number;
      max: number;
      bucketCounts: number[];
      explicitBounds: number[];
    };

export interface OtlpMetricsRequest {
  resource: Record<string, AttributeValue>;
  scope: { name: string; version?: string };
  metrics: readonly OtlpMetric[];
  timeUnixNano: bigint;
  startTimeUnixNano?: bigint;
}

class ProtoWriter {
  private readonly chunks: Uint8Array[] = [];
  private length = 0;

  private raw(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.length += bytes.length;
  }

  varint(value: bigint): void {
    let remaining = BigInt.asUintN(64, value);
    const out: number[] = [];
    while (remaining >= 0x80n) {
      out.push(Number(remaining & 0x7fn) | 0x80);
      remaining >>= 7n;
    }
    out.push(Number(remaining));
    this.raw(new Uint8Array(out));
  }

  tag(field: number, wireType: number): void {
    this.varint(BigInt((field << 3) | wireType));
  }

  string(field: number, value: string): void {
    const bytes = encoder.encode(value);
    this.tag(field, 2);
    this.varint(BigInt(bytes.length));
    this.raw(bytes);
  }

  message(field: number, message: ProtoWriter): void {
    const bytes = message.finish();
    this.tag(field, 2);
    this.varint(BigInt(bytes.length));
    this.raw(bytes);
  }

  varintField(field: number, value: number | bigint): void {
    this.tag(field, 0);
    this.varint(BigInt(value));
  }

  fixed64Field(field: number, value: bigint): void {
    this.tag(field, 1);
    const bytes = new Uint8Array(8);
    let remaining = BigInt.asUintN(64, value);
    for (let index = 0; index < 8; index += 1) {
      bytes[index] = Number(remaining & 0xffn);
      remaining >>= 8n;
    }
    this.raw(bytes);
  }

  doubleField(field: number, value: number): void {
    this.tag(field, 1);
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, value, true);
    this.raw(new Uint8Array(buffer));
  }

  packedFixed64(field: number, values: readonly bigint[]): void {
    const bytes = new Uint8Array(values.length * 8);
    values.forEach((value, index) => {
      let remaining = BigInt.asUintN(64, value);
      for (let byte = 0; byte < 8; byte += 1) {
        bytes[index * 8 + byte] = Number(remaining & 0xffn);
        remaining >>= 8n;
      }
    });
    this.tag(field, 2);
    this.varint(BigInt(bytes.length));
    this.raw(bytes);
  }

  packedDouble(field: number, values: readonly number[]): void {
    const buffer = new ArrayBuffer(values.length * 8);
    const view = new DataView(buffer);
    values.forEach((value, index) => {
      view.setFloat64(index * 8, value, true);
    });
    const bytes = new Uint8Array(buffer);
    this.tag(field, 2);
    this.varint(BigInt(bytes.length));
    this.raw(bytes);
  }

  finish(): Uint8Array {
    const result = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
}

function anyValueWriter(value: AttributeValue): ProtoWriter {
  const writer = new ProtoWriter();
  if (typeof value === "boolean") {
    writer.varintField(2, value ? 1 : 0);
  } else if (typeof value === "number") {
    if (Number.isInteger(value)) writer.varintField(3, toBigInt(value));
    else writer.doubleField(4, value);
  } else {
    writer.string(1, value);
  }
  return writer;
}

function toBigInt(value: number): bigint {
  return BigInt(Math.trunc(value));
}

function keyValueWriter(
  key: string,
  value: AttributeValue,
): ProtoWriter {
  const writer = new ProtoWriter();
  writer.string(1, key);
  writer.message(2, anyValueWriter(value));
  return writer;
}

function writeAttributes(
  writer: ProtoWriter,
  field: number,
  attributes: Record<string, AttributeValue>,
): void {
  const entries = Object.entries(attributes).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  for (const [key, value] of entries) {
    writer.message(field, keyValueWriter(key, value));
  }
}

function numberDataPointWriter(
  attributes: Record<string, AttributeValue>,
  value: number,
  startTimeUnixNano: bigint,
  timeUnixNano: bigint,
): ProtoWriter {
  const point = new ProtoWriter();
  writeAttributes(point, 7, attributes);
  point.fixed64Field(2, startTimeUnixNano);
  point.fixed64Field(3, timeUnixNano);
  point.doubleField(4, value);
  return point;
}

function histogramDataPointWriter(
  metric: Extract<OtlpMetric, { kind: "histogram" }>,
  startTimeUnixNano: bigint,
  timeUnixNano: bigint,
): ProtoWriter {
  const point = new ProtoWriter();
  writeAttributes(point, 9, metric.attributes);
  point.fixed64Field(2, startTimeUnixNano);
  point.fixed64Field(3, timeUnixNano);
  point.fixed64Field(4, toBigInt(metric.count));
  point.doubleField(5, metric.sum);
  point.packedFixed64(
    6,
    metric.bucketCounts.map((count) => toBigInt(count)),
  );
  point.packedDouble(7, metric.explicitBounds);
  point.doubleField(11, metric.min);
  point.doubleField(12, metric.max);
  return point;
}

function deltaStartTime(
  startTimeUnixNano: bigint,
  timeUnixNano: bigint,
): bigint {
  // Better Stack drops delta sums with very short windows (nanosecond
  // scale); keep at least 1ms so rounding cannot collapse the window.
  const earliestSafeStart =
    timeUnixNano > 1_000_000n ? timeUnixNano - 1_000_000n : 0n;
  return startTimeUnixNano < earliestSafeStart
    ? startTimeUnixNano
    : earliestSafeStart;
}

function metricWriter(
  metric: OtlpMetric,
  startTimeUnixNano: bigint,
  timeUnixNano: bigint,
): ProtoWriter {
  const writer = new ProtoWriter();
  writer.string(1, metric.name);
  writer.string(3, metric.unit ?? "1");

  if (metric.kind === "count") {
    const sum = new ProtoWriter();
    sum.message(
      1,
      numberDataPointWriter(
        metric.attributes,
        metric.value,
        deltaStartTime(startTimeUnixNano, timeUnixNano),
        timeUnixNano,
      ),
    );
    sum.varintField(2, 1);
    sum.varintField(3, 1);
    writer.message(7, sum);
  } else if (metric.kind === "gauge") {
    const gauge = new ProtoWriter();
    gauge.message(
      1,
      numberDataPointWriter(
        metric.attributes,
        metric.value,
        startTimeUnixNano <= timeUnixNano
          ? startTimeUnixNano
          : timeUnixNano,
        timeUnixNano,
      ),
    );
    writer.message(5, gauge);
  } else {
    const histogram = new ProtoWriter();
    histogram.message(
      1,
      histogramDataPointWriter(
        metric,
        deltaStartTime(startTimeUnixNano, timeUnixNano),
        timeUnixNano,
      ),
    );
    histogram.varintField(2, 1);
    writer.message(9, histogram);
  }

  return writer;
}

export function encodeMetricsRequest(request: OtlpMetricsRequest): Uint8Array {
  const start = request.startTimeUnixNano ?? request.timeUnixNano;

  const resource = new ProtoWriter();
  writeAttributes(resource, 1, request.resource);

  const scope = new ProtoWriter();
  scope.string(1, request.scope.name);
  if (request.scope.version) scope.string(2, request.scope.version);

  const scopeMetrics = new ProtoWriter();
  scopeMetrics.message(1, scope);
  for (const metric of request.metrics) {
    scopeMetrics.message(
      2,
      metricWriter(metric, start, request.timeUnixNano),
    );
  }

  const resourceMetrics = new ProtoWriter();
  resourceMetrics.message(1, resource);
  resourceMetrics.message(2, scopeMetrics);

  const exportRequest = new ProtoWriter();
  exportRequest.message(1, resourceMetrics);
  return exportRequest.finish();
}
