// Runtime host helpers for components and route guards. Uses the browser
// location on the client and the current request URL during SSR, so server
// and client render identical cross-host hrefs.
import { getRequestEvent } from "@solidjs/web";

import {
  dashInternalToPublic,
  isLocalHostname,
  surfaceForHost,
  type Surface,
} from "./hosts";

export function currentHostname(): string {
  if (typeof window !== "undefined") return window.location.hostname;
  const event = getRequestEvent();
  if (event) return new URL(event.request.url).hostname;
  return "acw.rest";
}

export function currentSurface(): Surface {
  return surfaceForHost(currentHostname());
}

/** Absolute public URL of the current page (used as `?redirect=` values). */
export function currentPublicUrl(): string {
  if (typeof window !== "undefined") return window.location.href;
  const event = getRequestEvent();
  if (event) return event.request.url;
  return "/";
}

export function isLocalRuntime(): boolean {
  return isLocalHostname(currentHostname());
}

/**
 * Public URL of the current page with any internal dash rewrite undone, so it
 * is safe to use as a `?redirect=` value from both server and client.
 */
export function currentPublicPageUrl(): string {
  const url = new URL(currentPublicUrl());
  if (surfaceForHost(url.hostname) === "dash") {
    url.pathname = dashInternalToPublic(url.pathname);
  }
  return url.toString();
}
