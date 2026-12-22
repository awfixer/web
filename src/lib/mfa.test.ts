import { describe, expect, test } from "vitest";

import {
  STEP_UP_MAX_AGE_MS,
  accountIsMfaVerified,
  canRegisterPasskey,
  hasFreshStepUp,
  isMfaVerifiedSessionPath,
  isPasskeySessionVerificationPath,
  isPendingMfaAllowedPath,
  safeRedirectTarget,
} from "./mfa";

describe("mfa policy helpers", () => {
  test("only passkey verification endpoints issue an MFA-verified session", () => {
    expect(
      isPasskeySessionVerificationPath("/passkey/verify-authentication"),
    ).toBe(true);
    expect(
      isPasskeySessionVerificationPath("/passkey/verify-registration"),
    ).toBe(true);
    expect(isPasskeySessionVerificationPath("/sign-in/email")).toBe(false);
    expect(isPasskeySessionVerificationPath("/verify-email")).toBe(false);
  });

  test("device token redemption and passkey verification issue MFA-verified sessions", () => {
    expect(isMfaVerifiedSessionPath("/passkey/verify-authentication")).toBe(
      true,
    );
    expect(isMfaVerifiedSessionPath("/passkey/verify-registration")).toBe(true);
    expect(isMfaVerifiedSessionPath("/device/token")).toBe(true);
    expect(isMfaVerifiedSessionPath("/sign-in/email")).toBe(false);
    expect(isMfaVerifiedSessionPath("/device/approve")).toBe(false);
  });

  test("pending sessions can only reach sign-in, verification, and passkey challenge routes", () => {
    expect(isPendingMfaAllowedPath("/get-session")).toBe(true);
    expect(isPendingMfaAllowedPath("/sign-in/passkey")).toBe(true);
    expect(isPendingMfaAllowedPath("/passkey/verify-authentication")).toBe(true);
    expect(isPendingMfaAllowedPath("/one-time-token/verify")).toBe(true);
    expect(isPendingMfaAllowedPath("/reset-password/token")).toBe(true);
    expect(isPendingMfaAllowedPath("/change-password")).toBe(false);
    expect(isPendingMfaAllowedPath("/passkey/delete-passkey")).toBe(false);
    expect(isPendingMfaAllowedPath("/delete-user")).toBe(false);
    expect(isPendingMfaAllowedPath("/device/approve")).toBe(false);
    expect(isPendingMfaAllowedPath("/api-key/create")).toBe(false);
  });

  test("registration is first-passkey-only until the session is MFA verified", () => {
    expect(canRegisterPasskey(0, false)).toBe(true);
    expect(canRegisterPasskey(1, false)).toBe(false);
    expect(canRegisterPasskey(1, true)).toBe(true);
  });

  test("MFA requires verified email, a verified session, and a registered passkey", () => {
    expect(
      accountIsMfaVerified({
        emailVerified: true,
        sessionMfaVerified: true,
        passkeyCount: 1,
      }),
    ).toBe(true);
    expect(
      accountIsMfaVerified({
        emailVerified: false,
        sessionMfaVerified: true,
        passkeyCount: 1,
      }),
    ).toBe(false);
    expect(
      accountIsMfaVerified({
        emailVerified: true,
        sessionMfaVerified: false,
        passkeyCount: 1,
      }),
    ).toBe(false);
    expect(
      accountIsMfaVerified({
        emailVerified: true,
        sessionMfaVerified: true,
        passkeyCount: 0,
      }),
    ).toBe(false);
  });

  test("redirect targets stay local or on trusted acw hosts", () => {
    expect(safeRedirectTarget("/account?verified=1")).toBe(
      "/account?verified=1",
    );
    expect(safeRedirectTarget("https://dash.acw.rest/orders")).toBe(
      "https://dash.acw.rest/orders",
    );
    expect(safeRedirectTarget("https://accounts.acw.rest/device")).toBe(
      "https://accounts.acw.rest/device",
    );
    expect(safeRedirectTarget("http://localhost:3000/dash")).toBe(
      "http://localhost:3000/dash",
    );
    expect(safeRedirectTarget("https://evil.example")).toBeUndefined();
    expect(safeRedirectTarget("https://acw.rest.evil.example/")).toBeUndefined();
    expect(safeRedirectTarget("http://acw.rest/")).toBeUndefined();
    expect(safeRedirectTarget("//evil.example")).toBeUndefined();
    expect(safeRedirectTarget("/\\evil.example")).toBeUndefined();
  });

  test("step-up freshness accepts only recent passkey assertions", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    expect(hasFreshStepUp(new Date(now - 60_000), now)).toBe(true);
    expect(hasFreshStepUp(new Date(now - STEP_UP_MAX_AGE_MS), now)).toBe(true);
    expect(hasFreshStepUp(new Date(now - STEP_UP_MAX_AGE_MS - 1), now)).toBe(
      false,
    );
    expect(hasFreshStepUp(new Date(now + 10 * 60_000), now)).toBe(false);
    expect(hasFreshStepUp(new Date(now + 10_000), now)).toBe(true);
    expect(hasFreshStepUp(null, now)).toBe(false);
    expect(hasFreshStepUp(undefined, now)).toBe(false);
    expect(hasFreshStepUp("not-a-date", now)).toBe(false);
    expect(hasFreshStepUp(new Date(now - 1000).toISOString(), now)).toBe(true);
  });
});
