import "server-only";

import { and, eq } from "drizzle-orm";
import { env } from "virtual:solid-env/server";

import { authDb } from "../lib/auth-db";
import { hmacSha256Hex, sha256Hex } from "../lib/hmac";
import { account } from "../lib/auth-schema";

const DISCORD_PROVIDER = "discord";

/** Discord user id linked to an acw account via Better Auth linkSocial, if any. */
export async function linkedDiscordId(userId: string): Promise<string | null> {
  try {
    const rows = await authDb
      .select({ accountId: account.accountId })
      .from(account)
      .where(
        and(
          eq(account.userId, userId),
          eq(account.providerId, DISCORD_PROVIDER),
        ),
      )
      .limit(1);
    const id = rows[0]?.accountId;
    return typeof id === "string" && id.trim().length > 0 ? id.trim() : null;
  } catch (error) {
    console.error("[bot] could not read linked Discord account", error);
    return null;
  }
}

export interface BotApiResult {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

interface BotApiOptions {
  method?: "GET" | "POST" | "DELETE";
  discordId?: string;
  body?: unknown;
}

/**
 * Calls the Elixir bot API on Fly with the same HMAC envelope style as the
 * signed Worker -> Medusa account requests:
 *   HMAC-SHA256(secret, `${timestamp}\n${method}\n${path}\n${discordId}`)
 * plus a SHA-256 body hash when a body is present. The acting Discord user
 * id comes from Better Auth's linked account row, never from the browser.
 */
export async function botApi(
  path: string,
  options: BotApiOptions = {},
): Promise<BotApiResult> {
  const base = env.BOT_API_URL?.trim().replace(/\/+$/, "");
  const secret = env.BOT_API_SECRET;
  if (!base || !secret) {
    return {
      ok: false,
      status: 503,
      error: "The bot API is not configured yet.",
    };
  }

  const method = options.method ?? "GET";
  const discordId = options.discordId ?? "";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  // When the request carries a body, the envelope binds the SHA-256 of the
  // exact bytes; body-less requests keep the original message (both sides —
  // src/server/bot.ts and bot/lib/kingdombot_web/plugs/bot_service_auth.ex —
  // must change together).
  const bodyText =
    options.body !== undefined ? JSON.stringify(options.body) : null;
  const bodyHash = bodyText === null ? null : await sha256Hex(bodyText);
  const signature = await hmacSha256Hex(
    secret,
    bodyHash
      ? `${timestamp}\n${method}\n${path}\n${discordId}\n${bodyHash}`
      : `${timestamp}\n${method}\n${path}\n${discordId}`,
  );

  const headers: Record<string, string> = {
    accept: "application/json",
    "x-acw-bot-timestamp": timestamp,
    "x-acw-bot-signature": signature,
  };
  if (bodyText !== null) {
    headers["content-type"] = "application/json";
  }

  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: bodyText,
      signal: AbortSignal.timeout(8000),
    });
    const text = await response.text();
    let data: unknown = undefined;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    if (!response.ok) {
      const message =
        data && typeof data === "object" && "error" in data
          ? String((data as { error?: unknown }).error)
          : `The bot API returned HTTP ${response.status}.`;
      return { ok: false, status: response.status, data, error: message };
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    console.error("[bot] API request failed", error);
    return {
      ok: false,
      status: 0,
      error: "Could not reach the bot right now.",
    };
  }
}
