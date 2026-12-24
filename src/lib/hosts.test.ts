import { describe, expect, test } from "vitest";

import {
  accountsHref,
  authRedirectTarget,
  DISCORD_JOIN_URL,
  dashHref,
  dashInternalToPublic,
  dashPublicToInternal,
  dashRedirectUrl,
  isAuthPath,
  isKnownGatedSitePath,
  isPublicAccountsPath,
  isPublicSitePath,
  isPublicVerifyPath,
  loginHref,
  verifyCallbackRewrite,
  mfaHref,
  retiredHostRedirect,
  safeRedirectTarget,
  signupHref,
  siteHref,
  siteRedirectUrl,
  surfaceForHost,
  verifyInternalToPublic,
  verifyPageHref,
  verifyPublicToInternal,
  verifyRequestPath,
  verifyStartHref,
} from "./hosts";

describe("host surfaces", () => {
  test("maps subdomains to surfaces", () => {
    expect(surfaceForHost("acw.rest")).toBe("site");
    expect(surfaceForHost("www.acw.rest")).toBe("site");
    expect(surfaceForHost("accounts.acw.rest")).toBe("accounts");
    expect(surfaceForHost("dash.acw.rest")).toBe("dash");
    expect(surfaceForHost("verify.acw.rest")).toBe("verify");
    expect(surfaceForHost("accounts.localhost")).toBe("accounts");
    expect(surfaceForHost("dash.localhost")).toBe("dash");
    expect(surfaceForHost("verify.localhost")).toBe("verify");
    expect(surfaceForHost("localhost")).toBe("site");
  });

  test("verify host exposes only the landing page, OAuth endpoints, and assets", () => {
    for (const path of [
      "/",
      "/start",
      "/callback",
      "/verify",
      "/images/og.jpg",
      "/assets/app.js",
      "/favicon.ico",
    ]) {
      expect(isPublicVerifyPath(path), path).toBe(true);
    }
    for (const path of ["/things", "/verify/start", "/nope", "/verify/callback"]) {
      expect(isPublicVerifyPath(path), path).toBe(false);
    }
  });

  test("verify paths rewrite only the OAuth API routes; the page path stays for the router", () => {
    expect(verifyRequestPath("/")).toBe("/");
    expect(verifyRequestPath("/verify")).toBe("/verify");
    expect(verifyRequestPath("/start")).toBe("/api/discord/role-connection/start");
    expect(verifyRequestPath("/callback")).toBe(
      "/api/discord/role-connection/callback",
    );
    expect(verifyRequestPath("/verify/start")).toBe(
      "/api/discord/role-connection/start",
    );
    expect(verifyRequestPath("/verify/callback")).toBe(
      "/api/discord/role-connection/callback",
    );
    expect(verifyRequestPath("/assets/app.js")).toBe("/assets/app.js");
  });

  test("registered apex verify callback rewrites only on acw.rest", () => {
    expect(verifyCallbackRewrite("acw.rest", "/auth/discord/callback")).toBe(
      "/api/discord/role-connection/callback",
    );
    expect(verifyCallbackRewrite("www.acw.rest", "/auth/discord/callback")).toBeNull();
    expect(verifyCallbackRewrite("verify.acw.rest", "/auth/discord/callback")).toBeNull();
    expect(verifyCallbackRewrite("acw.rest", "/callback")).toBeNull();
  });

  test("verify host and localhost links", () => {
    expect(DISCORD_JOIN_URL).toBe("https://l.acw.rest/discord");
    expect(verifyPublicToInternal("/")).toBe("/verify");
    expect(verifyInternalToPublic("/verify")).toBe("/");
    expect(verifyPageHref("acw.rest", "?utm_source=dash")).toBe(
      "https://verify.acw.rest/?utm_source=dash",
    );
    expect(verifyPageHref("localhost")).toBe("/verify");
    expect(verifyStartHref("verify.acw.rest", "?utm_source=discord")).toBe(
      "/start?utm_source=discord",
    );
    expect(verifyStartHref("acw.rest", "")).toBe(
      "https://verify.acw.rest/start",
    );
    expect(verifyStartHref("localhost", "?x=1")).toBe("/verify/start?x=1");
  });

  test("site public allowlist keeps the agreed pages open", () => {
    for (const path of [
      "/",
      "/pod",
      "/pod/trailer",
      "/noise",
      "/noise/a-dispatch",
      "/legal",
      "/legal/privacy",
      "/things",
      "/things/item/thing",
      "/doohickeys",
      "/who",
      "/places",
      "/places/somewhere",
      "/credits",
      "/pages/marketing",
      "/index",
      "/robots.txt",
      "/llms.txt",
      "/images/og.jpg",
      "/assets/app.js",
      "/api/auth/get-session",
      "/api/webhooks/resend",
      "/_server",
      "/health",
    ]) {
      expect(isPublicSitePath(path), path).toBe(true);
    }
  });

  test("site gate covers cart, support, users, and anything else", () => {
    for (const path of [
      "/cart",
      "/support",
      "/account",
      "/users",
      "/users/1",
      "/dash",
      "/dash/orders",
      "/login",
      "/signup",
      "/mfa",
      "/device",
      "/one-time-token",
      "/things/other",
      "/shop",
      "/something-new",
    ]) {
      expect(isPublicSitePath(path), path).toBe(false);
    }
  });

  test("only real gated routes redirect signed-out visitors to login", () => {
    for (const path of ["/cart", "/cart/", "/support", "/users", "/users/1"]) {
      expect(isKnownGatedSitePath(path), path).toBe(true);
    }
    expect(isKnownGatedSitePath("/nope")).toBe(false);
    expect(isKnownGatedSitePath("/something-new")).toBe(false);
  });

  test("auth paths are recognised", () => {
    for (const path of [
      "/login",
      "/signup",
      "/mfa",
      "/device",
      "/one-time-token",
    ]) {
      expect(isAuthPath(path), path).toBe(true);
    }
    expect(isAuthPath("/account")).toBe(false);
  });

  test("accounts host only exposes auth, static, and API paths", () => {
    expect(isPublicAccountsPath("/login")).toBe(true);
    expect(isPublicAccountsPath("/mfa")).toBe(true);
    expect(isPublicAccountsPath("/device")).toBe(true);
    expect(isPublicAccountsPath("/api/auth/get-session")).toBe(true);
    expect(isPublicAccountsPath("/")).toBe(false);
    expect(isPublicAccountsPath("/things")).toBe(false);
    expect(isPublicAccountsPath("/dash")).toBe(false);
  });

  test("dash public paths map to the internal /dash routes", () => {
    expect(dashPublicToInternal("/")).toBe("/dash");
    expect(dashPublicToInternal("/orders")).toBe("/dash/orders");
    expect(dashPublicToInternal("/connections")).toBe("/dash/connections");
    expect(dashInternalToPublic("/dash")).toBe("/");
    expect(dashInternalToPublic("/dash/orders")).toBe("/orders");
    expect(dashInternalToPublic("/dash/connections")).toBe("/connections");
  });
});

describe("cross-host hrefs", () => {
  test("production site links name the accounts and dash origins", () => {
    expect(accountsHref("/login", "acw.rest")).toBe(
      "https://accounts.acw.rest/login",
    );
    expect(dashHref("/orders", "acw.rest")).toBe(
      "https://dash.acw.rest/orders",
    );
    expect(siteHref("/support", "dash.acw.rest")).toBe("https://acw.rest/support");
    expect(siteHref("/legal", "accounts.acw.rest")).toBe("https://acw.rest/legal");
  });

  test("same-surface links stay relative", () => {
    expect(accountsHref("/login", "accounts.acw.rest")).toBe("/login");
    expect(dashHref("/orders", "dash.acw.rest")).toBe("/orders");
    expect(siteHref("/things", "acw.rest")).toBe("/things");
  });

  test("localhost keeps single-origin paths and /dash routes", () => {
    expect(accountsHref("/login", "localhost")).toBe("/login");
    expect(dashHref("/", "localhost")).toBe("/dash");
    expect(dashHref("/orders", "localhost")).toBe("/dash/orders");
    expect(siteHref("/support", "localhost")).toBe("/support");
    expect(siteRedirectUrl("/things", "localhost")).toBe("/things");
    expect(dashRedirectUrl("/connections", "localhost")).toBe("/dash/connections");
    expect(loginHref("/cart", "localhost")).toBe("/login?redirect=%2Fcart");
  });

  test("redirect params carry absolute production URLs", () => {
    expect(siteRedirectUrl("/things", "acw.rest")).toBe(
      "https://acw.rest/things",
    );
    expect(dashRedirectUrl("/security", "dash.acw.rest")).toBe(
      "https://dash.acw.rest/security",
    );
    expect(loginHref("https://dash.acw.rest/orders", "acw.rest")).toBe(
      "https://accounts.acw.rest/login?redirect=https%3A%2F%2Fdash.acw.rest%2Forders",
    );
    expect(loginHref("/noise/secret", "acw.rest")).toBe(
      "https://accounts.acw.rest/login?redirect=https%3A%2F%2Facw.rest%2Fnoise%2Fsecret",
    );
    expect(signupHref("/noise/secret?ref=post", "acw.rest")).toBe(
      "https://accounts.acw.rest/signup?redirect=https%3A%2F%2Facw.rest%2Fnoise%2Fsecret%3Fref%3Dpost",
    );
    expect(
      mfaHref(
        { stepup: true, redirect: "https://dash.acw.rest/" },
        "dash.acw.rest",
      ),
    ).toBe(
      "https://accounts.acw.rest/mfa?redirect=https%3A%2F%2Fdash.acw.rest%2F&stepup=1",
    );
    expect(mfaHref({ redirect: "/support" }, "acw.rest")).toBe(
      "https://accounts.acw.rest/mfa?redirect=https%3A%2F%2Facw.rest%2Fsupport",
    );
  });

  test("relative post-auth targets resolve to the site host in production", () => {
    expect(authRedirectTarget("/noise/secret", "accounts.acw.rest")).toBe(
      "https://acw.rest/noise/secret",
    );
    expect(authRedirectTarget("/support?ticket=1", "accounts.acw.rest")).toBe(
      "https://acw.rest/support?ticket=1",
    );
    expect(authRedirectTarget("/cart", "localhost")).toBe("/cart");
    expect(
      authRedirectTarget("https://dash.acw.rest/orders", "accounts.acw.rest"),
    ).toBe("https://dash.acw.rest/orders");
    expect(authRedirectTarget("https://evil.example/", "acw.rest")).toBe(
      undefined,
    );
  });

  test("the retired bot dashboard host redirects to dash.acw.rest", () => {
    expect(retiredHostRedirect("dash.bot.acw.rest", "/", "")).toBe(
      "https://dash.acw.rest/",
    );
    expect(retiredHostRedirect("dash.bot.acw.rest", "/orders", "?x=1")).toBe(
      "https://dash.acw.rest/orders?x=1",
    );
    expect(retiredHostRedirect("dash.acw.rest", "/orders", "")).toBeNull();
    expect(retiredHostRedirect("acw.rest", "/", "")).toBeNull();
  });

  test("trusted redirects accept only acw hosts and local hosts", () => {
    expect(safeRedirectTarget("https://dash.acw.rest/")).toBe(
      "https://dash.acw.rest/",
    );
    expect(safeRedirectTarget("https://discordbot.acw.rest/")).toBe(
      "https://discordbot.acw.rest/",
    );
    expect(safeRedirectTarget("https://evil.example/")).toBeUndefined();
    expect(safeRedirectTarget("http://dash.acw.rest/")).toBeUndefined();
    expect(safeRedirectTarget("http://127.0.0.1:3000/dash")).toBe(
      "http://127.0.0.1:3000/dash",
    );
  });
});
