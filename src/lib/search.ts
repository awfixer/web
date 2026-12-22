/**
 * Reads a route search param as a non-empty string. TanStack Router's default
 * search parser turns numeric values like `?stepup=1` or `?verified=1` into
 * numbers, so string-only helpers silently dropped them and the router
 * canonicalized them away (which broke the step-up flow and caused a redirect
 * loop between dash.acw.rest and accounts.acw.rest).
 */
export function searchString(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return undefined;
}
