// Pure helpers for the verify.acw.rest Discord Linked Roles flow (shared by
// the API handlers, the page, and tests).

import {
  DISCORD_ROLE_STATE_COOKIE,
  DISCORD_ROLE_STATE_MAX_AGE_SECONDS,
  type DiscordTier,
} from "./discord-role";
import { isLocalHostname } from "./hosts";

export type VerifyResult = "verified" | "no_subscription" | "not_linked" | "error";

const VERIFY_ERROR_CODES = new Set([
  "state",
  "denied",
  "oauth",
  "not_configured",
  "subscription_lookup",
  "sync",
  "exchange",
]);

export function verifyErrorCode(value: unknown): string {
  return typeof value === "string" && VERIFY_ERROR_CODES.has(value)
    ? value
    : "oauth";
}

export function verifyResultCode(value: unknown): VerifyResult | null {
  return value === "verified" ||
    value === "no_subscription" ||
    value === "not_linked" ||
    value === "error"
    ? value
    : null;
}

export function verifyTierParam(value: unknown): DiscordTier {
  return value === "base" || value === "pro" || value === "max"
    ? value
    : "none";
}

/**
 * Exact redirect URI registered in the Discord developer portal. Production
 * reuses the existing registered apex callback route (rewritten by middleware
 * to the verify callback API handler) because Discord's developer portal
 * redirect URI list is not editable through the bot token API.
 */
export function verifyCallbackUri(hostname: string, origin: string): string {
  if (isLocalHostname(hostname)) return `${origin}/verify/callback`;
  return "https://acw.rest/auth/discord/callback";
}

/** Absolute URL back to the verify landing page with result query params. */
export function verifyResultUrl(
  hostname: string,
  origin: string,
  params: Record<string, string | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const base = isLocalHostname(hostname)
    ? `${origin}/verify`
    : "https://verify.acw.rest/";
  return `${base}?${search.toString()}`;
}

export function randomStateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function stateCookieHeader(input: {
  value: string;
  secure: boolean;
  maxAgeSeconds?: number;
  domain?: string;
}): string {
  const maxAge = input.maxAgeSeconds ?? DISCORD_ROLE_STATE_MAX_AGE_SECONDS;
  return [
    `${DISCORD_ROLE_STATE_COOKIE}=${input.value}`,
    "Path=/",
    ...(input.domain ? [`Domain=${input.domain}`] : []),
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    ...(input.secure ? ["Secure"] : []),
  ].join("; ");
}

export function clearedStateCookieHeader(
  secure: boolean,
  domain?: string,
): string {
  return stateCookieHeader({ value: "", secure, maxAgeSeconds: 0, domain });
}

/** Shared parent-domain cookie for the cross-subdomain OAuth handoff. */
export function verifyStateCookieDomain(hostname: string): string | undefined {
  return isLocalHostname(hostname) ? undefined : ".acw.rest";
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    return part.slice(separator + 1).trim();
  }
  return null;
}

export function requestIsSecure(url: URL): boolean {
  return url.protocol === "https:";
}
