// One error→message helper for every component: Better Auth and TanStack
// failures carry `{ message }`, plain throws carry Error.message, anything
// else falls back to the caller's copy.

export function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

/** Null-safe variant for optional error state. */
export function errorTextOrNull(error: unknown): string | null {
  if (error == null) return null;
  return error instanceof Error ? error.message : String(error);
}
