// Client-side Have I Been Pwned check using the k-anonymity range API.
// Only the first five hex characters of the password's SHA-1 hash leave the
// browser; the password and full hash never do.

const RANGE_URL = "https://api.pwnedpasswords.com/range/";

export type PasswordBreachResult =
  | { status: "safe" }
  | { status: "compromised"; count: number }
  | { status: "unavailable" };

export async function sha1Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto is unavailable.");
  }
  const digest = await subtle.digest(
    "SHA-1",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
}

export function parseRangeResponse(body: string, suffix: string): number {
  const wanted = `${suffix.toUpperCase()}:`;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.toUpperCase().startsWith(wanted)) continue;
    const countText = line.slice(wanted.length);
    if (!/^\d+$/.test(countText)) continue;
    const count = Number(countText);
    if (Number.isSafeInteger(count) && count > 0) return count;
  }
  return 0;
}

// Signup only: a stalled range API must not leave the form's breach-status
// promise hanging, so the fetch is time-boxed and reads as "unavailable".
const RANGE_TIMEOUT_MS = 5000;

export async function checkPasswordBreached(
  password: string,
  fetcher: typeof fetch = fetch,
): Promise<PasswordBreachResult> {
  if (!password) return { status: "safe" };
  if (!globalThis.crypto?.subtle) return { status: "unavailable" };
  try {
    const hash = await sha1Hex(password);
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    const response = await fetcher(`${RANGE_URL}${prefix}`, {
      method: "GET",
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(RANGE_TIMEOUT_MS),
    });
    if (!response.ok) return { status: "unavailable" };
    const body = await response.text();
    const count = parseRangeResponse(body, suffix);
    return count > 0
      ? { status: "compromised", count }
      : { status: "safe" };
  } catch {
    return { status: "unavailable" };
  }
}
