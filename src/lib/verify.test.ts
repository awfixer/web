import { describe, expect, test } from "vitest";

import {
  clearedStateCookieHeader,
  readCookie,
  stateCookieHeader,
  verifyCallbackUri,
  verifyErrorCode,
  verifyResultCode,
  verifyResultUrl,
  verifyTierParam,
} from "./verify";

describe("verify flow URL helpers", () => {
  test("redirect URI is exact per host", () => {
    expect(verifyCallbackUri("verify.acw.rest", "https://verify.acw.rest")).toBe(
      "https://acw.rest/auth/discord/callback",
    );
    expect(verifyCallbackUri("localhost", "http://localhost:3000")).toBe(
      "http://localhost:3000/verify/callback",
    );
  });

  test("result URLs target the landing page with allowlisted params", () => {
    expect(
      verifyResultUrl("verify.acw.rest", "https://verify.acw.rest", {
        result: "verified",
        tier: "pro",
      }),
    ).toBe("https://verify.acw.rest/?result=verified&tier=pro");
    expect(
      verifyResultUrl("localhost", "http://localhost:3000", {
        result: "error",
        code: "state",
      }),
    ).toBe("http://localhost:3000/verify?result=error&code=state");
  });

  test("result and error codes reject unknown values", () => {
    expect(verifyResultCode("verified")).toBe("verified");
    expect(verifyResultCode("nope")).toBeNull();
    expect(verifyErrorCode("state")).toBe("state");
    expect(verifyErrorCode("made_up")).toBe("oauth");
    expect(verifyErrorCode(undefined)).toBe("oauth");
    expect(verifyTierParam("max")).toBe("max");
    expect(verifyTierParam("gold")).toBe("none");
  });
});

describe("verify state cookie", () => {
  test("serializes secure production and non-secure localhost cookies", () => {
    const secure = stateCookieHeader({
      value: "abc",
      secure: true,
      domain: ".acw.rest",
    });
    expect(secure).toContain("acw_discord_role_state=abc");
    expect(secure).toContain("Domain=.acw.rest");
    expect(secure).toContain("HttpOnly");
    expect(secure).toContain("SameSite=Lax");
    expect(secure).toContain("Max-Age=600");
    expect(secure).toContain("Secure");

    const local = stateCookieHeader({ value: "abc", secure: false });
    expect(local).not.toContain("Secure");
  });

  test("clears with Max-Age=0", () => {
    expect(clearedStateCookieHeader(true, ".acw.rest")).toContain("Max-Age=0");
    expect(clearedStateCookieHeader(true, ".acw.rest")).toContain("Domain=.acw.rest");
    expect(clearedStateCookieHeader(true, ".acw.rest")).toContain("acw_discord_role_state=");
  });

  test("reads one cookie without matching similar names", () => {
    const request = new Request("https://verify.acw.rest/", {
      headers: {
        cookie:
          "other=1; acw_discord_role_state=state123; acw_discord_role_state_extra=nope",
      },
    });
    expect(readCookie(request, "acw_discord_role_state")).toBe("state123");
    expect(readCookie(request, "missing")).toBeNull();
  });
});
