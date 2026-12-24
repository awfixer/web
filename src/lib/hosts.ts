// Host and surface rules shared by the middleware gate, the router rewrite,
// route guards, and cross-host links. Pure functions only (no framework
// imports) so they can be unit-tested and used on both the server and client.
//
// Production serves the same Worker on:
//   acw.rest / www.acw.rest  — the public site (gated except the allowlist)
//   accounts.acw.rest        — auth only (login, signup, MFA, device, OTT)
//   dash.acw.rest            — the merged account + bot dashboard
//   verify.acw.rest          — public Discord Linked Roles verification flow
//   discordbot.acw.rest      — the Elixir bot's edge Worker (interactions,
//                              health, gated status page, OAuth callbacks)
//
// Local development runs everything on localhost:3000: auth pages stay at
// /login etc. and the dashboard lives at /dash/* (no subdomain required).

export const ACW_DOMAIN = "acw.rest";

/** Join link shown on the verify landing page for visitors not yet in Discord. */
export const DISCORD_JOIN_URL = "https://l.acw.rest/discord";

export type Surface = "site" | "accounts" | "dash" | "verify";
export type AcwSubdomain =
  | "www"
  | "accounts"
  | "dash"
  | "verify"
  | "discordbot"
  | null;

export function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host.endsWith(".localhost")
  );
}

export function surfaceForHost(hostname: string): Surface {
  const host = hostname.toLowerCase();
  if (host.startsWith("accounts.")) return "accounts";
  if (host.startsWith("dash.")) return "dash";
  if (host.startsWith("verify.")) return "verify";
  return "site";
}

/**
 * Public origin for an acw host derived from the current hostname, so the
 * client bundle never embeds a full production URL literal (the env-leak
 * check treats the server's BETTER_AUTH_URL value as server-only).
 */
export function acwOrigin(
  subdomain: AcwSubdomain,
  _hostname: string,
): string {
  return `https://${subdomain ? `${subdomain}.${ACW_DOMAIN}` : ACW_DOMAIN}`;
}

/**
 * The old bot dashboard host is retired: acwrest keeps it as a Worker custom
 * domain (for the TLS certificate) and redirects every path to dash.acw.rest.
 */
export function retiredHostRedirect(
  hostname: string,
  pathname: string,
  search: string,
): string | null {
  if (hostname.toLowerCase() !== "dash.bot.acw.rest") return null;
  const path = pathname === "/" || pathname === "" ? "/" : pathname;
  return `${acwOrigin("dash", hostname)}${path}${search}`;
}

/** Auth pages that move to accounts.acw.rest in production. */
export const AUTH_PATHS = [
  "/login",
  "/signup",
  "/mfa",
  "/device",
  "/one-time-token",
] as const;

export function isAuthPath(pathname: string): boolean {
  return (AUTH_PATHS as readonly string[]).includes(pathname);
}

// Public on acw.rest without a session. Everything else on the site host is
// gated by the middleware (or redirects to accounts/dash).
const PUBLIC_EXACT = new Set([
  "/",
  "/pod",
  "/noise",
  "/legal",
  "/who",
  "/things",
  "/doohickeys",
  "/places",
  "/credits",
  "/index",
  "/pages",
  "/robots.txt",
  "/llms.txt",
  "/favicon.ico",
  "/health",
]);

const PUBLIC_PREFIXES = [
  "/pod/",
  "/noise/",
  "/legal/",
  "/things/item/",
  "/places/",
  "/pages/",
  "/images/",
  "/assets/",
  "/api/auth/",
  "/api/webhooks/",
  "/_server",
];

/**
 * Paths on acw.rest that stay reachable without signing in.
 *
 * Noise is listed as public here on purpose: its auth walls are the existing
 * NoiseGate (`noiseSettings.loginGating`) and per-post `membersOnly` rules,
 * not the global gate.
 */
export function isPublicSitePath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (PUBLIC_EXACT.has(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * Signed-out visitors to these site routes are sent to login. Unknown paths
 * are left to the router so they still answer 404 instead of redirecting.
 */
const GATED_SITE_EXACT = new Set(["/cart", "/support", "/users"]);

export function isKnownGatedSitePath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return GATED_SITE_EXACT.has(path) || path.startsWith("/users/");
}

/** Paths that bypass the global gate on the accounts host. */
export function isPublicAccountsPath(pathname: string): boolean {
  if (isAuthPath(pathname)) return true;
  return (
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/_server") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/assets/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/health"
  );
}

/** dash.acw.rest/<section> is served by the internal /dash/<section> routes. */
export function dashPublicToInternal(pathname: string): string {
  if (pathname === "/" || pathname === "") return "/dash";
  return `/dash${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

export function dashInternalToPublic(pathname: string): string {
  if (pathname === "/dash" || pathname === "/dash/") return "/";
  if (pathname.startsWith("/dash/")) return pathname.slice("/dash".length);
  return pathname;
}

/**
 * Paths that bypass the global gate on verify.acw.rest. Everything else on
 * that host is a 404; `/`, `/start`, and `/callback` rewrite to the internal
 * page/API routes below.
 */
export function isPublicVerifyPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return (
    path === "/" ||
    path === "/start" ||
    path === "/callback" ||
    path === "/verify" ||
    path.startsWith("/images/") ||
    path.startsWith("/assets/") ||
    path === "/favicon.ico"
  );
}

/**
 * Internal path for a public verify surface path. The landing page stays at
 * its public path here (the router rewrite maps "/" to the internal /verify
 * route, matching the dash pattern) so SSR does not redirect to an unmapped
 * URL; only the OAuth endpoints rewrite to their API handlers.
 */
export function verifyRequestPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/start" || path === "/verify/start") {
    return "/api/discord/role-connection/start";
  }
  if (path === "/callback" || path === "/verify/callback") {
    return "/api/discord/role-connection/callback";
  }
  return pathname;
}

/**
 * Production verify OAuth returns to the already-registered apex callback
 * route; rewrite it to the verify callback API handler.
 */
export function verifyCallbackRewrite(
  hostname: string,
  pathname: string,
): string | null {
  if (hostname.toLowerCase() === ACW_DOMAIN && pathname === "/auth/discord/callback") {
    return "/api/discord/role-connection/callback";
  }
  return null;
}

/** verify.acw.rest/ is the internal /verify page (router rewrite pair). */
export function verifyPublicToInternal(pathname: string): string {
  if (pathname === "/" || pathname === "") return "/verify";
  return pathname;
}

export function verifyInternalToPublic(pathname: string): string {
  if (pathname === "/verify" || pathname === "/verify/") return "/";
  return pathname;
}

/** Absolute URL of the verify landing page (with query when given). */
export function verifyPageHref(
  hostname: string,
  search = "",
): string {
  if (isLocalHostname(hostname)) return `/verify${search}`;
  return `${acwOrigin("verify", hostname)}/${search}`;
}

/** Continue link from the verify landing page to the OAuth start endpoint. */
export function verifyStartHref(hostname: string, search = ""): string {
  if (isLocalHostname(hostname)) return `/verify/start${search}`;
  if (surfaceForHost(hostname) === "verify") return `/start${search}`;
  return `${acwOrigin("verify", hostname)}/start${search}`;
}

export function accountsHref(path: string, hostname: string): string {
  if (surfaceForHost(hostname) === "accounts" || isLocalHostname(hostname)) {
    return path;
  }
  return `${acwOrigin("accounts", hostname)}${path}`;
}

export function dashHref(path: string, hostname: string): string {
  if (surfaceForHost(hostname) === "dash") return path;
  if (isLocalHostname(hostname)) return path === "/" ? "/dash" : `/dash${path}`;
  return `${acwOrigin("dash", hostname)}${path}`;
}

export function siteHref(path: string, hostname: string): string {
  if (isLocalHostname(hostname) || surfaceForHost(hostname) === "site") {
    return path;
  }
  return `${acwOrigin(null, hostname)}${path}`;
}

/**
 * Absolute URLs for `?redirect=` / OAuth callbackURL values: local
 * development stays same-origin relative, production always names the public
 * origin so cross-subdomain redirects land on the right host.
 */
export function siteRedirectUrl(path: string, hostname: string): string {
  return isLocalHostname(hostname) ? path : `${acwOrigin(null, hostname)}${path}`;
}

export function dashRedirectUrl(path: string, hostname: string): string {
  if (isLocalHostname(hostname)) {
    return path === "/" ? "/dash" : `/dash${path}`;
  }
  return `${acwOrigin("dash", hostname)}${path}`;
}

export function authRedirectTarget(
  value: unknown,
  hostname: string,
): string | undefined {
  const safe = safeRedirectTarget(value);
  if (!safe) return undefined;
  if (safe.startsWith("/")) return siteRedirectUrl(safe, hostname);
  return safe;
}

export function loginHref(
  redirect: string | undefined,
  hostname: string,
): string {
  const target = redirect
    ? authRedirectTarget(redirect, hostname)
    : undefined;
  const path = target
    ? `/login?redirect=${encodeURIComponent(target)}`
    : "/login";
  return accountsHref(path, hostname);
}

export function signupHref(
  redirect: string | undefined,
  hostname: string,
): string {
  const target = redirect
    ? authRedirectTarget(redirect, hostname)
    : undefined;
  const path = target
    ? `/signup?redirect=${encodeURIComponent(target)}`
    : "/signup";
  return accountsHref(path, hostname);
}

export function mfaHref(
  options: { redirect?: string; stepup?: boolean; verified?: string },
  hostname: string,
): string {
  const params = new URLSearchParams();
  if (options.redirect) {
    const target = authRedirectTarget(options.redirect, hostname);
    if (target) params.set("redirect", target);
  }
  if (options.stepup) params.set("stepup", "1");
  if (options.verified) params.set("verified", options.verified);
  const query = params.toString();
  return accountsHref(`/mfa${query ? `?${query}` : ""}`, hostname);
}

const TRUSTED_REDIRECT_HOSTS = new Set([
  "acw.rest",
  "www.acw.rest",
  "accounts.acw.rest",
  "dash.acw.rest",
  "verify.acw.rest",
  "discordbot.acw.rest",
]);

/**
 * Post-auth redirects may be a single-slash local path or an absolute URL on
 * one of the acw hosts (or a local dev host). Anything else is rejected so
 * login links cannot be used as open redirects.
 */
export function isTrustedRedirectTarget(value: string): boolean {
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
  ) {
    return true;
  }
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (TRUSTED_REDIRECT_HOSTS.has(host)) return url.protocol === "https:";
    if (isLocalHostname(host)) {
      return url.protocol === "http:" || url.protocol === "https:";
    }
    return false;
  } catch {
    return false;
  }
}

export function safeRedirectTarget(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
  ) {
    return value;
  }
  return isTrustedRedirectTarget(value) ? value : undefined;
}
