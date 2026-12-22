import type { ParentProps } from "solid-js";
import { NoHydration } from "solid-js";
import { HydrationScript, getRequestEvent } from "@solidjs/web";

import { appCss, routeCss, themeScript } from "virtual:document-assets";

// The document shell (the index.html replacement), picked up by the
// src/Document.* convention; it must render the full <html>.
//
// The theme bootstrap and the single global stylesheet are inlined on the
// server: the theme script is tiny and must run before first paint, and the
// stylesheet is one small file shared by every page — inlining removes two
// render-blocking requests from the critical path. The <head> is wrapped in
// <NoHydration> so the browser keeps that server-rendered head as-is, and
// virtual:document-assets returns empty strings to the client build so neither
// source enters the browser bundle.

function routeCssKey(pathname: string): string | undefined {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (path === "/things") return "things";
  if (path === "/places") return "places";
  if (path === "/legal") return "legal";
  if (path === "/noise" || path.startsWith("/noise/")) return "noise";
  if (path === "/pod" || path.startsWith("/pod/")) return "pod";
  if (path === "/index") return "index";
  if (path === "/login" || path === "/signup") return "auth";
  if (path === "/account") return "account";
  if (path === "/shop" || path.startsWith("/shop/") || path === "/cart") {
    return "shop";
  }
  if (path === "/users" || path.startsWith("/users/")) return "users";
  return undefined;
}

export default function Document(props: ParentProps) {
  let routeKey: string | undefined;
  let routeStyle = "";
  if (import.meta.env.SSR) {
    const event = getRequestEvent();
    if (event) {
      routeKey = routeCssKey(new URL(event.request.url).pathname);
      if (routeKey) routeStyle = routeCss[routeKey] ?? "";
    }
  }
  return (
    <html lang="en">
      <head>
        <NoHydration>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="color-scheme" content="dark light" />
          <meta name="theme-color" content="#000000" />
          <link rel="icon" href="/favicon.ico" />
          <link rel="index" href="/index" />
          <link
            rel="alternate"
            type="text/markdown"
            href="/llms.txt"
            title="acw llms.txt"
          />
          <title>acw</title>
          <style data-app-css="true" innerHTML={appCss} />
          {routeKey && routeStyle ? (
            <style data-route-css={routeKey} innerHTML={routeStyle} />
          ) : null}
          <script innerHTML={themeScript} />
          <HydrationScript />
        </NoHydration>
      </head>
      <body>{props.children}</body>
    </html>
  );
}
