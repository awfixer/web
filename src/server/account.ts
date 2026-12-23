import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import { getAuthenticatorName } from "@better-auth/passkey";
import { desc, eq } from "drizzle-orm";
import { getRequestEvent } from "@solidjs/web";
import { env } from "virtual:solid-env/server";

import { isAdminAccount, parseList } from "../lib/admin";
import { auth } from "../lib/auth";
import { authDb } from "../lib/auth-db";
import { passkey } from "../lib/auth-schema";
import type { AccountPasskey } from "../lib/account-types";
import { accountIsMfaVerified, hasFreshStepUp } from "../lib/mfa";

export interface Account {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  mfaVerified: boolean;
  stepUpAt: string | null;
  stepUpFresh: boolean;
  role: string;
  isAdmin: boolean;
  passkeys: AccountPasskey[];
  createdAt: string;
}

function passkeyProvider(
  aaguid: string | null,
  backedUp: boolean,
  deviceType: string,
): string {
  return (
    getAuthenticatorName(aaguid) ??
    (backedUp
      ? "Synced passkey"
      : deviceType === "multiDevice"
        ? "Multi-device passkey"
        : "Device passkey")
  );
}

/**
 * Every Better Auth session cookie value carried by the request, in jar
 * order. Browsers send a host-only cookie and a `Domain=.acw.rest` cookie
 * with the same name as two separate jar entries, and Better Auth reads the
 * first one — so a stale pre-split host-only token (auth used to live on
 * acw.rest) masks the live domain-wide session. Callers that get `null`
 * from the plain read retry per cookie with this list.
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
 * Minimal Better Auth client surface the retry needs; the test suite passes
 * a differently-typed (memory-adapter) instance, so this is structural
 * rather than `typeof auth`.
 */
interface AuthSessionReader {
  api: {
    getSession(context: { headers: Headers }): Promise<unknown>;
  };
}

/** Reads the Better Auth session, retrying each session cookie in turn. */
export async function readSessionForRequest(
  request: Request,
  authInstance: AuthSessionReader = auth,
): Promise<Awaited<ReturnType<typeof auth.api.getSession>>> {
  const read = (headers: Headers) =>
    authInstance.api.getSession({ headers }) as Promise<
      Awaited<ReturnType<typeof auth.api.getSession>> | null
    >;

  const full = await read(request.headers);
  if (full?.user) return full;

  const candidates = sessionCookieCandidates(request);
  if (candidates.length <= 1) return full;
  for (const cookiePair of candidates) {
    const session = await read(new Headers({ cookie: cookiePair }));
    if (session?.user) return session;
  }
  return full;
}

/** The signed-in Better Auth account for this request, or null. */
export async function readAccount(): Promise<Account | null> {
  const event = getRequestEvent();
  if (!event) return null;

  try {
    const session = await readSessionForRequest(event.request);
    const user = session?.user;
    if (!user) return null;

    const passkeys = await authDb
      .select({
        id: passkey.id,
        name: passkey.name,
        aaguid: passkey.aaguid,
        createdAt: passkey.createdAt,
        backedUp: passkey.backedUp,
        deviceType: passkey.deviceType,
      })
      .from(passkey)
      .where(eq(passkey.userId, user.id))
      .orderBy(desc(passkey.createdAt));

    const mappedPasskeys = passkeys.map((row) => ({
      id: row.id,
      name: row.name?.trim() || null,
      provider: passkeyProvider(row.aaguid, row.backedUp, row.deviceType),
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : row.createdAt
            ? String(row.createdAt)
            : null,
      backedUp: Boolean(row.backedUp),
      deviceType: row.deviceType,
    }));
    const sessionMfaVerified = Boolean(
      (session.session as { mfaVerified?: boolean }).mfaVerified,
    );
    const rawStepUpAt = (session.session as { stepUpAt?: unknown }).stepUpAt;
    const stepUpAt =
      rawStepUpAt instanceof Date
        ? rawStepUpAt.toISOString()
        : typeof rawStepUpAt === "string" && rawStepUpAt.length > 0
          ? rawStepUpAt
          : null;
    const role =
      typeof (user as { role?: unknown }).role === "string"
        ? ((user as { role: string }).role ?? "user")
        : "user";
    const adminUserIds = parseList(env.BETTER_AUTH_ADMIN_USER_IDS);

    Sentry.setUser({ id: user.id, email: user.email, username: user.name });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      mfaVerified: accountIsMfaVerified({
        emailVerified: Boolean(user.emailVerified),
        sessionMfaVerified,
        passkeyCount: mappedPasskeys.length,
      }),
      stepUpAt,
      stepUpFresh: hasFreshStepUp(stepUpAt),
      role,
      isAdmin: isAdminAccount({ userId: user.id, role, adminUserIds }),
      passkeys: mappedPasskeys,
      createdAt:
        user.createdAt instanceof Date
          ? user.createdAt.toISOString()
          : String(user.createdAt ?? ""),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "auth", operation: "readAccount" },
    });
    console.error("account: could not read Better Auth session", error);
    return null;
  }
}

/** Throws unless the request carries a session with a verified MFA passkey. */
export async function requireAccount(): Promise<Account> {
  const account = await readAccount();
  if (!account) {
    throw new Error("You need to sign in to continue.");
  }
  if (!account.emailVerified) {
    throw new Error("Verify your email address to continue.");
  }
  if (!account.mfaVerified) {
    throw new Error("Set up and verify a passkey to continue.");
  }
  return account;
}

/**
 * Throws unless the request carries a session whose email is verified and
 * whose passkey MFA requirement is satisfied. Account commerce reads resolve
 * the Medusa customer by email, so an unverified or un-MFA'd address must
 * never reach them.
 */
export async function requireVerifiedAccount(): Promise<Account> {
  return requireAccount();
}

/**
 * Throws unless the request carries an MFA-verified account whose last
 * passkey assertion is fresh (15 minutes). Every dashboard data read and
 * write uses this so the step-up rule holds server-side even if a page gate
 * were bypassed.
 */
export async function requireStepUpAccount(): Promise<Account> {
  const account = await requireAccount();
  if (!account.stepUpFresh) {
    throw new Error("Verify with your passkey to continue.");
  }
  return account;
}
