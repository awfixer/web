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

import { loadShopCatalog } from "./lib/medusa";
import { buildSiteIndex, renderLlmsTxt } from "./lib/site-index";
import type { ShopProduct } from "./lib/shop-types";

// Canonicalize page navigations to the apex domain so auth cookies and
// callback URLs always live on https://acw.rest (Better Auth's baseURL).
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

// `/pages` is only a namespace for direct-link marketing pages; the bare URL
// points at the shop. `/pages/<slug>` passes through to the app router.
function redirectPagesToShop(request: Request): Response | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (url.pathname !== "/pages" && url.pathname !== "/pages/") return undefined;
  return new Response(null, {
    status: 302,
    headers: { location: new URL("/shop", url.origin).toString() },
  });
}

// Generate /llms.txt on demand from the same catalog that renders /index.
// The shop catalog lives in Medusa, so product entries are included when the
// backend is reachable and omitted when it is not.
async function serveLlmsTxt(request: Request): Promise<Response | undefined> {
  if (request.method !== "GET" && request.method !== "HEAD") return undefined;
  const url = new URL(request.url);
  if (url.pathname !== "/llms.txt") return undefined;

  let products: ShopProduct[] = [];
  try {
    const catalog = await loadShopCatalog();
    products = catalog.configured && !catalog.error ? catalog.products : [];
  } catch {
    // Keep the static index available even if the shop backend is down.
  }

  const body = renderLlmsTxt(url.origin, buildSiteIndex(products));
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

// createAPIHandler serves the GET/POST/... exports of the modules under
// src/api (mounted at /api — see the fileRoutes config in vite.config.ts)
// and passes everything else down the chain. It takes the request event
// directly and hands that same event to the handler (params written onto it).
export default [
  async (event, next) => redirectWww(event.request) ?? next(),
  async (event, next) => redirectPagesToShop(event.request) ?? next(),
  async (event, next) => (await serveLlmsTxt(event.request)) ?? next(),
  createAPIHandler(routes),
] satisfies StartMiddleware[];
