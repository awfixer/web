#!/usr/bin/env bun
// One-time (idempotent) Discord application setup for Linked Roles.
//
//   DISCORD_TOKEN=<bot token> DISCORD_CLIENT_ID=<application id> \
//     bun run scripts/discord-linked-roles-setup.ts
//
// Sets the application's Linked Roles verification URL and registers the
// `verified` + `tier` role connection metadata. Everything else (the OAuth2
// redirect URL and per-role requirements) is configured in the Discord
// developer portal / server settings as described at the end of the output.

import { DISCORD_ROLE_METADATA_SCHEMA } from "../src/lib/discord-role";

const API_BASE = "https://discord.com/api/v10";
const DEFAULT_VERIFICATION_URL =
  "https://verify.acw.rest/?utm_source=discord&utm_medium=linked_role";

const token =
  process.env.DISCORD_TOKEN?.trim() ||
  process.env.DISCORD_BOT_TOKEN?.trim() ||
  "";
const applicationId =
  process.env.DISCORD_APPLICATION_ID?.trim() ||
  process.env.DISCORD_CLIENT_ID?.trim() ||
  process.env.CLIENT_ID?.trim() ||
  "";
const verificationUrl =
  process.env.DISCORD_ROLE_VERIFICATION_URL?.trim() ||
  DEFAULT_VERIFICATION_URL;

if (!token || !applicationId) {
  console.error(
    [
      "Missing DISCORD_TOKEN (bot token) or DISCORD_CLIENT_ID (application id).",
      "Usage:",
      "  DISCORD_TOKEN=... DISCORD_CLIENT_ID=... bun run scripts/discord-linked-roles-setup.ts",
    ].join("\n"),
  );
  process.exit(1);
}

async function discord(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      authorization: `Bot ${token}`,
      "content-type": "application/json",
      accept: "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    throw new Error(
      `Discord ${init.method ?? "GET"} ${path} failed (HTTP ${response.status}): ${
        typeof data === "string" ? data : JSON.stringify(data)
      }`,
    );
  }
  return data;
}

try {
  const application = (await discord("/applications/@me", {
    method: "PATCH",
    body: JSON.stringify({ role_connections_verification_url: verificationUrl }),
  })) as { id?: string; role_connections_verification_url?: string | null };

  const metadata = await discord(
    `/applications/${encodeURIComponent(applicationId)}/role-connections/metadata`,
    {
      method: "PUT",
      body: JSON.stringify(DISCORD_ROLE_METADATA_SCHEMA),
    },
  );

  console.log(
    JSON.stringify(
      {
        applicationId,
        verificationUrl:
          application.role_connections_verification_url ?? verificationUrl,
        metadata,
      },
      null,
      2,
    ),
  );

  console.log(`
Manual Discord steps that cannot be done through the API:
1. Developer Portal -> your app -> OAuth2 -> General -> Redirects:
   add  https://verify.acw.rest/callback
2. Server Settings -> Roles -> create/select the roles, then Links -> Add requirement -> this app:
   - Verified: Active membership  equals  true
   - Base:     Subscription tier   equals  1
   - Pro:      Subscription tier   equals  2
   - Max:      Subscription tier   equals  3
3. Channel permissions: @everyone can only see the verify/start channel; the Verified role can see the rest.
4. Worker secrets: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_ROLE_TOKEN_KEY (separate from DISCORD_TOKEN).
`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
