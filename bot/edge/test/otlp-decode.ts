export interface ProtoField {
  field: number;
  wire: number;
  value: bigint | Uint8Array;
}

function readVarint(bytes: Uint8Array, start: number): {
  value: bigint;
  next: number;
} {
  let value = 0n;
  let shift = 0n;
  let offset = start;
  while (offset < bytes.length) {
    const byte = bytes[offset]!;
    offset += 1;
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: offset };
    shift += 7n;
  }
  throw new Error("truncated varint");
}

export function decodeFields(bytes: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    offset = tag.next;
    const field = Number(tag.value >> 3n);
    const wire = Number(tag.value & 7n);
    if (wire === 0) {
      const value = readVarint(bytes, offset);
      offset = value.next;
      fields.push({ field, wire, value: value.value });
    } else if (wire === 1) {
      fields.push({ field, wire, value: bytes.slice(offset, offset + 8) });
      offset += 8;
    } else if (wire === 2) {
      const length = readVarint(bytes, offset);
      offset = length.next;
      const end = offset + Number(length.value);
      fields.push({ field, wire, value: bytes.slice(offset, end) });
      offset = end;
    } else if (wire === 5) {
      fields.push({ field, wire, value: bytes.slice(offset, offset + 4) });
      offset += 4;
    } else {
      throw new Error(`unsupported wire type ${wire}`);
    }
  }
  return fields;
}

export function fieldsFor(
  fields: ProtoField[],
  field: number,
): ProtoField[] {
  return fields.filter((entry) => entry.field === field);
}

export function messageFields(
  fields: ProtoField[],
  field: number,
): ProtoField[][] {
  return fieldsFor(fields, field).map((entry) =>
    decodeFields(entry.value as Uint8Array),
  );
}

export function stringValue(fields: ProtoField[], field: number): string | undefined {
  const entry = fieldsFor(fields, field)[0];
  if (!entry) return undefined;
  return new TextDecoder().decode(entry.value as Uint8Array);
}

export function doubleFromFixed64(entry: ProtoField | undefined): number {
  const bytes = entry?.value as Uint8Array;
  return new DataView(bytes.buffer, bytes.byteOffset, 8).getFloat64(0, true);
}

export function fixed64Value(entry: ProtoField | undefined): bigint {
  const bytes = entry?.value as Uint8Array;
  let result = 0n;
  for (let index = 7; index >= 0; index -= 1) {
    result = (result << 8n) | BigInt(bytes[index]!);
  }
  return result;
}

export function varintValue(entry: ProtoField | undefined): bigint {
  return (entry?.value as bigint | undefined) ?? 0n;
}

export function attributeMap(
  fields: ProtoField[],
  attributeField = 1,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const kv of messageFields(fields, attributeField)) {
    const key = stringValue(kv, 1);
    if (!key) continue;
    const valueFields = messageFields(kv, 2)[0] ?? [];
    const stringValueField = fieldsFor(valueFields, 1)[0];
    if (stringValueField) {
      result[key] = new TextDecoder().decode(stringValueField.value as Uint8Array);
      continue;
    }
    const boolField = fieldsFor(valueFields, 2)[0];
    if (boolField) {
      result[key] = boolField.value === 1n;
      continue;
    }
    const intField = fieldsFor(valueFields, 3)[0];
    if (intField) {
      result[key] = Number(intField.value as bigint);
      continue;
    }
    const doubleField = fieldsFor(valueFields, 4)[0];
    if (doubleField) result[key] = doubleFromFixed64(doubleField);
  }
  return result;
}
