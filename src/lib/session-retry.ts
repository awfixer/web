// Stale host-only session-cookie retry for the Better Auth session reads.
//
// Auth predates the accounts/dash split: sign-ins used to run on acw.rest and
// set HOST-ONLY session cookies there. Browsers send a host-only cookie
// before a `Domain=.acw.rest` cookie with the same name, and Better Auth
// reads the first same-name cookie — so a dead pre-split token on the apex
// shadows the live domain-wide session (dash/accounts only receive the
// domain cookie, which is why they kept working). Sign-in responses cannot
// heal the jar: a Domain cookie never replaces a host-only jar entry.
//
// This module is a leaf on purpose: it takes the Better Auth instance as a
// parameter (the test suite passes a memory-adapter instance) so importing
// it never drags the production auth/email/env graph into a test.

/** Minimal Better Auth client surface the retry needs. */
export interface AuthSessionReader {
  api: {
    getSession(context: { headers: Headers }): Promise<unknown>;
  };
}

/**
 * Every Better Auth session cookie (`name=value` pair) carried by the
 * request, in jar order. Browsers hold a host-only cookie and a domain-wide
 * cookie as two separate jar entries under the same name.
 */
export function sessionCookieCandidates(request: Request): string[] {
  const header = request.headers.get("cookie");
  if (!header) return [];
  const names = new Set([
    "__Secure-better-auth.session_token",
    "better-auth.session_token",
  ]);
  const pairs: string[] = [];
  for (const pair of header.split(";")) {
    const eq = pair.indexOf("=");
    if (eq === -1) continue;
    if (names.has(pair.slice(0, eq).trim())) pairs.push(pair.trim());
  }
  return pairs;
}

/**
 * Reads the Better Auth session: the full cookie jar first, then each
 * same-name session cookie individually when that returns null and the jar
 * carries more than one candidate.
 */
export async function readSessionForRequest(
  request: Request,
  authInstance: AuthSessionReader,
): Promise<{ user?: unknown; session?: unknown } | null> {
  const full = (await authInstance.api.getSession({
    headers: request.headers,
  })) as { user?: unknown; session?: unknown } | null;
  if (full?.user) return full;

  const candidates = sessionCookieCandidates(request);
  if (candidates.length <= 1) return full;
  for (const cookiePair of candidates) {
    const session = (await authInstance.api.getSession({
      headers: new Headers({ cookie: cookiePair }),
    })) as { user?: unknown; session?: unknown } | null;
    if (session?.user) return session;
  }
  return full;
}
