// Shared MFA policy helpers. These stay pure so the Better Auth hooks and
// client-side gates use exactly the same rules.

export const MFA_PENDING_ALLOWED_PATHS = new Set([
  "/get-session",
  "/ok",
  "/sign-out",
  "/sign-in/email",
  "/sign-in/passkey",
  "/sign-up/email",
  "/send-verification-email",
  "/verify-email",
  "/request-password-reset",
  "/reset-password",
  "/error",
  "/delete-user/callback",
  "/passkey/generate-authenticate-options",
  "/passkey/verify-authentication",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/list-user-passkeys",
  "/one-time-token/verify",
]);

export function isPendingMfaAllowedPath(
  path: string | null | undefined,
): boolean {
  if (!path) return false;
  if (MFA_PENDING_ALLOWED_PATHS.has(path)) return true;
  return path.startsWith("/reset-password/");
}

export function isPasskeySessionVerificationPath(
  path: string | null | undefined,
): boolean {
  return (
    path === "/passkey/verify-authentication" ||
    path === "/passkey/verify-registration"
  );
}

/**
 * Session-creating endpoints that are allowed to issue an MFA-verified
 * session without a fresh passkey assertion: passkey verification itself,
 * and device-token redemption (the device code was approved by an already
 * MFA-verified browser session).
 */
export function isMfaVerifiedSessionPath(
  path: string | null | undefined,
): boolean {
  return isPasskeySessionVerificationPath(path) || path === "/device/token";
}

/** Registration is allowed for a pending session only when it is the first passkey. */
export function canRegisterPasskey(
  passkeyCount: number,
  mfaVerified: boolean,
): boolean {
  return mfaVerified || passkeyCount === 0;
}

export function accountIsMfaVerified(input: {
  emailVerified: boolean;
  sessionMfaVerified: boolean;
  passkeyCount: number;
}): boolean {
  return (
    input.emailVerified && input.sessionMfaVerified && input.passkeyCount > 0
  );
}

// Re-exported because every MFA-facing route needs the redirect sanitizer
// alongside the session predicates; authRedirectTarget stays in ./hosts.
export { safeRedirectTarget } from "./hosts";

/**
 * How long a fresh passkey assertion unlocks accounts.acw.rest and
 * dash.acw.rest before the step-up challenge is required again.
 */
export const STEP_UP_MAX_AGE_MS = 15 * 60 * 1000;

/**
 * True when the session's last passkey assertion is recent enough for the
 * sensitive subdomains. Missing, malformed, or future timestamps fail closed.
 */
export function hasFreshStepUp(
  stepUpAt: unknown,
  now: number = Date.now(),
): boolean {
  const time =
    stepUpAt instanceof Date
      ? stepUpAt.getTime()
      : typeof stepUpAt === "string" || typeof stepUpAt === "number"
        ? new Date(stepUpAt).getTime()
        : Number.NaN;
  if (!Number.isFinite(time)) return false;
  const age = now - time;
  return age >= -60_000 && age <= STEP_UP_MAX_AGE_MS;
}
