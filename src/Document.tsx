import type { ParentProps } from "solid-js";
import { NoHydration } from "solid-js";
import { HydrationScript, getRequestEvent } from "@solidjs/web";

import { appCss, routeCss, themeScript } from "virtual:document-assets";
import { env } from "virtual:solid-env/client";

import { betterStackTagSnippet } from "./lib/betterstack-tag";
import {
  dashPublicToInternal,
  surfaceForHost,
  verifyPublicToInternal,
} from "./lib/hosts";
import { routeCssKey } from "./lib/route-css";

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

export default function Document(props: ParentProps) {
  const betterStackScript = betterStackTagSnippet({
    token: env.VITE_BETTERSTACK_JS_TAG_TOKEN,
    environment: import.meta.env.MODE,
    release: __APP_RELEASE__,
  });
  let routeKey: string | undefined;
  let routeStyle = "";
  if (import.meta.env.SSR) {
    const event = getRequestEvent();
    if (event) {
      const url = new URL(event.request.url);
      const surface = surfaceForHost(url.hostname);
      const pathname =
        surface === "dash" &&
        url.pathname !== "/dash" &&
        !url.pathname.startsWith("/dash/")
          ? dashPublicToInternal(url.pathname)
          : surface === "verify"
            ? verifyPublicToInternal(url.pathname)
            : url.pathname;
      routeKey = routeCssKey(pathname);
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
          <meta name="application-name" content="acw" />
          <meta name="apple-mobile-web-app-title" content="acw" />
          <link rel="icon" href="/favicon.ico" sizes="any" />
          <link
            rel="icon"
            type="image/png"
            sizes="32x32"
            href="/images/favicon-32x32.png"
          />
          <link
            rel="icon"
            type="image/png"
            sizes="16x16"
            href="/images/favicon-16x16.png"
          />
          <link
            rel="apple-touch-icon"
            sizes="180x180"
            href="/images/apple-touch-icon.png"
          />
          <link rel="manifest" href="/images/site.webmanifest" />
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
          {betterStackScript ? <script innerHTML={betterStackScript} /> : null}
          <HydrationScript />
        </NoHydration>
      </head>
      <body>{props.children}</body>
    </html>
  );
}
