import "server-only";

import type { DiscordRoleConnectionPayload } from "../lib/discord-role";

export const DISCORD_API_BASE = "https://discord.com/api/v10";
export const DISCORD_OAUTH_AUTHORIZE_URL =
  "https://discord.com/oauth2/authorize";

export class DiscordApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = "DiscordApiError";
    this.status = status;
    this.code = code;
  }
}

export interface DiscordTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scope: string;
}

export interface DiscordUser {
  id: string;
  username: string;
  globalName: string | null;
}

interface RawTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
}

function parseTokens(data: unknown): DiscordTokens {
  const raw = (data ?? {}) as RawTokenResponse;
  const accessToken = typeof raw.access_token === "string" ? raw.access_token : "";
  const expiresIn =
    typeof raw.expires_in === "number" && Number.isFinite(raw.expires_in)
      ? raw.expires_in
      : 0;
  if (!accessToken || expiresIn <= 0) {
    throw new DiscordApiError("Discord returned an invalid token response.", 502);
  }
  return {
    accessToken,
    refreshToken:
      typeof raw.refresh_token === "string" && raw.refresh_token.length > 0
        ? raw.refresh_token
        : null,
    expiresInSeconds: expiresIn,
    scope: typeof raw.scope === "string" ? raw.scope : "",
  };
}

async function discordError(response: Response): Promise<DiscordApiError> {
  let code: string | null = null;
  let message = `Discord API request failed (HTTP ${response.status}).`;
  try {
    const body = (await response.json()) as { error?: unknown; error_description?: unknown };
    if (typeof body.error === "string") code = body.error;
    if (typeof body.error_description === "string" && body.error_description.trim()) {
      message = body.error_description.trim();
    } else if (typeof body.error === "string" && body.error.trim()) {
      message = body.error.trim();
    }
  } catch {
    // Keep the generic status message when Discord did not answer JSON.
  }
  return new DiscordApiError(message, response.status, code);
}

function basicAuth(clientId: string, clientSecret: string): string {
  return `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
}

async function tokenRequest(
  clientId: string,
  clientSecret: string,
  form: URLSearchParams,
): Promise<DiscordTokens> {
  const response = await fetch(`${DISCORD_API_BASE}/oauth2/token`, {
    method: "POST",
    headers: {
      authorization: basicAuth(clientId, clientSecret),
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw await discordError(response);
  return parseTokens(await response.json());
}

export async function exchangeDiscordCode(input: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<DiscordTokens> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
  });
  return tokenRequest(input.clientId, input.clientSecret, form);
}

export async function refreshDiscordAccessToken(input: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<DiscordTokens> {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
  });
  return tokenRequest(input.clientId, input.clientSecret, form);
}

export async function getDiscordUser(
  accessToken: string,
): Promise<DiscordUser> {
  const response = await fetch(`${DISCORD_API_BASE}/users/@me`, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw await discordError(response);
  const raw = (await response.json()) as {
    id?: unknown;
    username?: unknown;
    global_name?: unknown;
  };
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) throw new DiscordApiError("Discord returned no user id.", 502);
  return {
    id,
    username: typeof raw.username === "string" ? raw.username : "",
    globalName:
      typeof raw.global_name === "string" && raw.global_name.length > 0
        ? raw.global_name
        : null,
  };
}

export async function updateDiscordRoleConnection(input: {
  accessToken: string;
  applicationId: string;
  payload: DiscordRoleConnectionPayload;
}): Promise<void> {
  const response = await fetch(
    `${DISCORD_API_BASE}/users/@me/applications/${encodeURIComponent(input.applicationId)}/role-connection`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${input.accessToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(input.payload),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw await discordError(response);
  // Drain the body so the runtime can release the connection.
  await response.body?.cancel().catch(() => undefined);
}

export function buildDiscordAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(DISCORD_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("scope", "identify role_connections.write");
  url.searchParams.set("state", input.state);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("prompt", "consent");
  return url.toString().replaceAll("+", "%20");
}
