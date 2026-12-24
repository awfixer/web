// The server middleware chain (wired via `start.middleware` in
// vite.config.ts). Each function is `(event, next) => Response`: the request
// is `event.request`, and `next()` takes no arguments — assign
// `event.request` before calling it to hand a different request downstream.
// Per-request render inputs (`event.nonce`, `event.renderMode`) go on the
// event before `next()` too, since the page render runs inside it. The chain
// fronts every request the server dispatches — page renders, server function
// calls, and API routes alike — and runs inside the request-event scope, so
// getRequestEvent() and the session helpers work here exactly as in
// application code.
import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

import { auth } from "./lib/auth";
import { readSessionForRequest } from "./lib/session-retry";
import {
  accountsHref,
  acwOrigin,
  dashInternalToPublic,
  isAuthPath,
  isKnownGatedSitePath,
  isLocalHostname,
  isPublicAccountsPath,
  isPublicSitePath,
  isPublicVerifyPath,
  retiredHostRedirect,
  surfaceForHost,
  verifyCallbackRewrite,
  verifyRequestPath,
} from "./lib/hosts";
import { loadShopCatalog } from "./lib/medusa";
import { hasFreshStepUp } from "./lib/mfa";
import { buildSiteIndex, renderLlmsTxt } from "./lib/site-index";
import type { ShopProduct } from "./lib/shop-types";

// Canonicalize page navigations to the apex domain so auth cookies and
// callback URLs always live on https://acw.rest.
function redirectWww(request: Request): Response | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (url.hostname !== "www.acw.rest") return undefined;
  url.hostname = "acw.rest";
  return new Response(null, {
    status: 308,
    headers: { location: url.toString() },
  });
}

function redirect(location: string, status = 302): Response {
  return new Response(null, {
    status,
    headers: { location, "cache-control": "no-store" },
  });
}

/** Same-origin request with the pathname swapped for an internal route. */
function rewriteRequestPath(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url.toString(), request);
}

interface GateSession {
  mfaVerified: boolean;
  stepUpAt: unknown;
}

/** Better Auth session summary for the host gate; any failure reads as signed out. */
async function readGateSession(request: Request): Promise<GateSession | null> {
  try {
    const session = (await readSessionForRequest(request, auth)) as {
      session?: { mfaVerified?: unknown; stepUpAt?: unknown };
      user?: unknown;
    } | null;
    if (!session?.user) return null;
    return {
      mfaVerified: Boolean(session.session?.mfaVerified),
      stepUpAt: session.session?.stepUpAt,
    };
  } catch (error) {
    console.error("[gate] session lookup failed", error);
    return null;
  }
}

/**
 * Host-aware login gate.
 *
 * acw.rest: public allowlist (home, pod, noise with its own NoiseGate, legal,
 *   shop catalog, who/things/places/credits/pages, index, llms.txt, static,
 *   auth endpoints, webhooks, /_server). Everything else needs an MFA-verified
 *   session; old auth paths redirect to accounts.acw.rest and /account to
 *   dash.acw.rest.
 * accounts.acw.rest: only the auth pages/API are reachable; signed-in
 *   visitors to "/" go to the dashboard after a fresh passkey step-up.
 * dash.acw.rest: session + MFA + fresh passkey step-up required; paths are
 *   rewritten to the internal /dash/* routes.
 */
async function hostGate(
  request: Request,
): Promise<{ response?: Response; request?: Request }> {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const surface = surfaceForHost(host);
  const local = isLocalHostname(host);
  const pathname = url.pathname;
  const accountsOrigin = acwOrigin("accounts", host);
  const dashOrigin = acwOrigin("dash", host);

  // Retired bot dashboard host: keep the Worker custom domain for its TLS
  // certificate and redirect everything to dash.acw.rest.
  const retiredTarget = retiredHostRedirect(host, pathname, url.search);
  if (retiredTarget) return { response: redirect(retiredTarget, 308) };

  // The verify OAuth redirect URI is the existing registered apex callback;
  // send it straight to the verify callback API handler before the site gate.
  const verifyCallbackTarget = verifyCallbackRewrite(host, pathname);
  if (verifyCallbackTarget) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return {
        response: new Response("Method not allowed", {
          status: 405,
          headers: { allow: "GET, HEAD" },
        }),
      };
    }
    return { request: rewriteRequestPath(request, verifyCallbackTarget) };
  }

  // API routes and Solid server functions enforce their own auth
  // (requireAccount / requireStepUpAccount) and must stay reachable for
  // public pages' data too.
  if (pathname.startsWith("/api/") || pathname.startsWith("/_server")) {
    return {};
  }

  if (surface === "verify") {
    if (!isPublicVerifyPath(pathname)) {
      return {
        response: new Response("Not found", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        }),
      };
    }
    if (
      pathname.startsWith("/images/") ||
      pathname.startsWith("/assets/") ||
      pathname === "/favicon.ico"
    ) {
      return {};
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return {
        response: new Response("Method not allowed", {
          status: 405,
          headers: { allow: "GET, HEAD" },
        }),
      };
    }
    const internal = verifyRequestPath(pathname);
    if (internal !== pathname) {
      return { request: rewriteRequestPath(request, internal) };
    }
    return {};
  }

  if (surface === "accounts") {
    if (isPublicAccountsPath(pathname)) {
      if (pathname === "/device" || pathname === "/mfa") {
        const session = await readGateSession(request);
        if (
          pathname === "/device" &&
          session?.mfaVerified &&
          !hasFreshStepUp(session.stepUpAt)
        ) {
          return {
            response: redirect(
              `/mfa?stepup=1&redirect=${encodeURIComponent(`${accountsOrigin}/device${url.search}`)}`,
            ),
          };
        }
      }
      return {};
    }
    const session = await readGateSession(request);
    const dashTarget = `${dashOrigin}/`;
    if (!session) {
      return {
        response: redirect(
          pathname === "/" ? "/login" : `/login?redirect=${encodeURIComponent(`${accountsOrigin}${pathname}${url.search}`)}`,
        ),
      };
    }
    if (!session.mfaVerified) {
      return {
        response: redirect(`/mfa?redirect=${encodeURIComponent(dashTarget)}`),
      };
    }
    if (!hasFreshStepUp(session.stepUpAt)) {
      return {
        response: redirect(
          `/mfa?stepup=1&redirect=${encodeURIComponent(dashTarget)}`,
        ),
      };
    }
    return { response: redirect(dashTarget) };
  }

  if (surface === "dash") {
    const target = request.url;
    const session = await readGateSession(request);
    if (!session) {
      return {
        response: redirect(
          `${accountsOrigin}/login?redirect=${encodeURIComponent(target)}`,
        ),
      };
    }
    if (!session.mfaVerified) {
      return {
        response: redirect(
          `${accountsOrigin}/mfa?redirect=${encodeURIComponent(target)}`,
        ),
      };
    }
    if (!hasFreshStepUp(session.stepUpAt)) {
      return {
        response: redirect(
          `${accountsOrigin}/mfa?stepup=1&redirect=${encodeURIComponent(target)}`,
        ),
      };
    }
    // Leave the public path (/orders, /connections, ...) on the request:
    // the router's rewrite maps it to the internal /dash/* routes. Rewriting
    // here made the SSR router canonicalize /dash/orders back to /orders in a
    // 307 loop.
    return {};
  }

  // Site host (acw.rest / www / localhost).
  if (!local) {
    if (isAuthPath(pathname)) {
      return {
        response: redirect(`${accountsOrigin}${pathname}${url.search}`, 308),
      };
    }
    if (pathname === "/account" || pathname.startsWith("/account/")) {
      const rest = pathname.slice("/account".length);
      return {
        response: redirect(`${dashOrigin}${rest}${url.search}`, 308),
      };
    }
    if (pathname === "/dash" || pathname.startsWith("/dash/")) {
      return {
        response: redirect(
          `${dashOrigin}${dashInternalToPublic(pathname)}${url.search}`,
          308,
        ),
      };
    }
  } else {
    if (isAuthPath(pathname)) return {};
    if (pathname === "/account" || pathname.startsWith("/account/")) {
      const rest = pathname.slice("/account".length);
      return {
        response: redirect(`/dash${rest}${url.search}`, 302),
      };
    }
    // Local development serves the verify OAuth endpoints under /verify/*.
    const verifyInternal = verifyRequestPath(pathname);
    if (verifyInternal !== pathname) {
      return { request: rewriteRequestPath(request, verifyInternal) };
    }
  }

  if (isPublicSitePath(pathname)) return {};
  // Unknown paths fall through to the router's 404 instead of bouncing
  // signed-out visitors to login; every real gated route is listed here.
  if (!isKnownGatedSitePath(pathname)) return {};

  const session = await readGateSession(request);
  if (!session) {
    const login = local
      ? `/login?redirect=${encodeURIComponent(request.url)}`
      : `${accountsHref("/login", host)}?redirect=${encodeURIComponent(request.url)}`;
    return { response: redirect(login) };
  }
  if (!session.mfaVerified) {
    const mfa = local
      ? `/mfa?redirect=${encodeURIComponent(request.url)}`
      : `${accountsHref("/mfa", host)}?redirect=${encodeURIComponent(request.url)}`;
    return { response: redirect(mfa) };
  }
  return {};
}

// `/pages` is only a namespace for direct-link marketing pages; the bare URL
// points at Curated Consumerism (`/things`). `/pages/<slug>` passes through
// to the app router. Old `/shop` URLs permanently move to `/things`.
function redirectLegacyShopPaths(request: Request): Response | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (surfaceForHost(url.hostname) !== "site") return undefined;
  if (url.pathname === "/pages" || url.pathname === "/pages/") {
    return new Response(null, {
      status: 302,
      headers: {
        location: new URL(`/things${url.search}`, url.origin).toString(),
      },
    });
  }
  if (url.pathname === "/shop" || url.pathname.startsWith("/shop/")) {
    const rest = url.pathname.slice("/shop".length);
    return new Response(null, {
      status: 308,
      headers: {
        location: new URL(`/things${rest}${url.search}`, url.origin).toString(),
      },
    });
  }
  return undefined;
}

// Generate /llms.txt on demand from the same catalog that renders /index.
// The shop catalog lives in Medusa, so product entries are included when the
// backend is reachable and omitted when it is not.
//
// Every /llms.txt request otherwise re-runs two sequential Medusa fetches
// (region + product list); the browser max-age doesn't help Worker isolates
// or crawlers, so the isolate keeps a short-lived copy of the last catalog.
const CATALOG_CACHE_TTL_MS = 120_000;
let cachedCatalog: { at: number; products: ShopProduct[] } | null = null;

async function siteIndexProducts(): Promise<ShopProduct[]> {
  const now = Date.now();
  if (cachedCatalog && now - cachedCatalog.at < CATALOG_CACHE_TTL_MS) {
    return cachedCatalog.products;
  }
  try {
    const catalog = await loadShopCatalog();
    const products =
      catalog.configured && !catalog.error ? catalog.products : [];
    cachedCatalog = { at: now, products };
    return products;
  } catch {
    // Keep the static index available even if the shop backend is down; keep
    // serving the last good list until the TTL expires, then drop it.
    if (cachedCatalog) return cachedCatalog.products;
    return [];
  }
}

async function serveLlmsTxt(request: Request): Promise<Response | undefined> {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (surfaceForHost(url.hostname) !== "site") return undefined;
  if (url.pathname !== "/llms.txt") return undefined;

  const body = renderLlmsTxt(url.origin, buildSiteIndex(await siteIndexProducts()));
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

// Uptime-probe target for the Worker (the bot's /health covers the Fly
// origin). Public per the hosts allowlist; a plain JSON ok without touching
// any backing service.
function serveHealth(request: Request): Response | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (surfaceForHost(url.hostname) !== "site") return undefined;
  if (url.pathname !== "/health") return undefined;

  return new Response(
    request.method === "HEAD" ? null : JSON.stringify({ status: "ok", service: "acwrest" }),
    {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
}

// Better Auth cookies predate the accounts/dash split: auth used to live on
// acw.rest, so those sign-ins set HOST-ONLY `better-auth.session_token`
// cookies on the apex. Browsers send a host-only cookie before a
// `Domain=.acw.rest` cookie with the same name, and Better Auth reads the
// first same-name cookie — the dead pre-split token shadows the live
// domain-wide session on acw.rest (dash/accounts only get the domain
// cookie, which is why they kept working). Sign-in responses cannot heal
// the jar (a Domain cookie never replaces a host-only one), so page and
// /_server responses expire the host-only variants: `Max-Age=0` without a
// Domain attribute deletes exactly the host-only entry and leaves the
// domain-wide cookies untouched.
const STALE_HOST_ONLY_AUTH_COOKIES = [
  "__Secure-better-auth.session_token",
  "better-auth.session_token",
  "__Secure-better-auth.session_data",
  "better-auth.session_data",
  "__Secure-better-auth.dont_remember_token",
  "better-auth.dont_remember_token",
  "__Secure-better-auth.csrf_token",
  "better-auth.csrf_token",
];

const EXPIRY_COOKIE_CACHE = new Map<string, string>(
  STALE_HOST_ONLY_AUTH_COOKIES.map((name) => [
    name,
    `${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
  ]),
);

function expireStaleHostOnlyAuthCookies(
  request: Request,
  response: Response,
): Response {
  if (request.method !== "GET" && request.method !== "HEAD") return response;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (
    !contentType.startsWith("text/html") &&
    !contentType.startsWith("application/json")
  ) {
    // Static assets and streamed binaries never need the jar heal; skipping
    // them avoids re-wrapping every image and asset response.
    return response;
  }
  const headers = new Headers(response.headers);
  for (const name of STALE_HOST_ONLY_AUTH_COOKIES) {
    headers.append("set-cookie", EXPIRY_COOKIE_CACHE.get(name)!);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// createAPIHandler serves the GET/POST/... exports of the modules under
// src/api (mounted at /api — see the fileRoutes config in vite.config.ts)
// and passes everything else down the chain. It takes the request event
// directly and hands that same event to the handler (params written onto it).
export default [
  async (event, next) =>
    expireStaleHostOnlyAuthCookies(event.request, await next()),
  async (event, next) => redirectWww(event.request) ?? next(),
  async (event, next) => {
    const result = await hostGate(event.request);
    if (result.response) return result.response;
    if (result.request) event.request = result.request;
    return next();
  },
  async (event, next) => redirectLegacyShopPaths(event.request) ?? next(),
  async (event, next) => (await serveLlmsTxt(event.request)) ?? next(),
  async (event, next) => serveHealth(event.request) ?? next(),
  createAPIHandler(routes),
] satisfies StartMiddleware[];
