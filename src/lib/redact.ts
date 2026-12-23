const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;

/**
 * Recursively replaces credential-like fields before an event leaves the app.
 * Array and plain-object shape is preserved; primitives pass through.
 */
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
