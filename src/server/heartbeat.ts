import "server-only";

const HEARTBEAT_TIMEOUT_MS = 5_000;

/**
 * Pings a Better Stack heartbeat URL. Never throws: a heartbeat failure must
 * not fail the scheduled job that just succeeded. Returns true only when the
 * heartbeat was configured and accepted.
 */
export async function pingHeartbeat(
  url: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const target = url?.trim();
  if (!target) return false;

  try {
    const response = await fetchImpl(target, {
      method: "GET",
      signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn("[betterstack] heartbeat failed", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(
      "[betterstack] heartbeat failed",
      error instanceof Error ? error.message : String(error),
    );
    return false;
  }
}
