// Server functions are remotely callable: their declared parameter types are
// not enforced on the wire, so untrusted values are coerced at the boundary.
// A malformed request must land in the normal friendly-error path (empty
// string → "missing" validation) instead of a TypeError from `.trim()` on a
// number, and long strings must be capped before they reach Medusa or Neon.

const MAX_INPUT_TEXT = 1000;

export function inputString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** String coercion with a hard length cap for free-text fields. */
export function inputText(value: unknown, maxLength = MAX_INPUT_TEXT): string {
  const raw = inputString(value);
  return raw.length > maxLength ? raw.slice(0, maxLength) : raw;
}

export function inputBoolean(value: unknown): boolean {
  return value === true;
}
