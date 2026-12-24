import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import { and, eq } from "drizzle-orm";
import { env } from "virtual:solid-env/server";

import type { AccountSubscriptionOverview } from "../lib/account-types";
import { authDb } from "../lib/auth-db";
import { account, user } from "../lib/auth-schema";
import {
  decideDiscordAccess,
  discordTierFromRank,
  discordTierLabel,
  EMPTY_DISCORD_ROLE_STATUS,
  buildDiscordRoleConnectionPayload,
  type DiscordAccessDecision,
  type DiscordRoleStatus,
  type DiscordTierRank,
} from "../lib/discord-role";
import {
  deleteDiscordRoleConnectionByDiscordId,
  findDiscordRoleConnectionByDiscordId,
  findDiscordRoleConnectionByUserId,
  listDiscordRoleConnections,
  updateDiscordRoleConnection as updateDiscordRoleConnectionRow,
  upsertDiscordRoleConnection,
  type DiscordRoleConnectionRow,
} from "../lib/discord-role-db";
import { loadSubscriptionOverviewForIdentity } from "../lib/medusa";
import {
  DiscordApiError,
  refreshDiscordAccessToken,
  updateDiscordRoleConnection,
  type DiscordTokens,
} from "./discord-api";
import {
  decryptDiscordToken,
  encryptDiscordToken,
} from "./discord-token-crypto";

const DISCORD_PROVIDER = "discord";
const REFRESH_MARGIN_MS = 60_000;

export interface LinkedDiscordIdentity {
  discordId: string;
  userId: string;
  name: string;
  email: string;
}

export interface DiscordOAuthConfig {
  clientId: string;
  clientSecret: string;
  tokenKey: string;
}

export function discordOAuthConfig(): DiscordOAuthConfig | null {
  const clientId = env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = env.DISCORD_CLIENT_SECRET?.trim();
  const tokenKey = env.DISCORD_ROLE_TOKEN_KEY;
  if (!clientId || !clientSecret || !tokenKey) return null;
  return { clientId, clientSecret, tokenKey };
}

export function discordRoleConfigured(): boolean {
  return discordOAuthConfig() !== null;
}

class DiscordReauthRequired extends Error {
  constructor(message = "Discord authorization must be renewed.") {
    super(message);
    this.name = "DiscordReauthRequired";
  }
}

/** Better Auth Discord link → website account for a Discord user id. */
export async function findLinkedIdentityByDiscordId(
  discordId: string,
): Promise<LinkedDiscordIdentity | null> {
  const rows = await authDb
    .select({
      userId: user.id,
      name: user.name,
      email: user.email,
    })
    .from(account)
    .innerJoin(user, eq(account.userId, user.id))
    .where(
      and(
        eq(account.providerId, DISCORD_PROVIDER),
        eq(account.accountId, discordId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    discordId,
    userId: row.userId,
    name: row.name,
    email: row.email,
  };
}

export async function findLinkedIdentityByUserId(
  userId: string,
): Promise<LinkedDiscordIdentity | null> {
  const rows = await authDb
    .select({
      discordId: account.accountId,
      userId: user.id,
      name: user.name,
      email: user.email,
    })
    .from(account)
    .innerJoin(user, eq(account.userId, user.id))
    .where(
      and(eq(account.userId, userId), eq(account.providerId, DISCORD_PROVIDER)),
    )
    .limit(1);
  const row = rows[0];
  if (!row || !row.discordId.trim()) return null;
  return {
    discordId: row.discordId.trim(),
    userId: row.userId,
    name: row.name,
    email: row.email,
  };
}

async function encryptTokens(
  tokens: { accessToken: string; refreshToken: string | null },
  tokenKey: string,
): Promise<{ accessToken: string; refreshToken: string | null }> {
  return {
    accessToken: await encryptDiscordToken(tokens.accessToken, tokenKey),
    refreshToken:
      tokens.refreshToken === null
        ? null
        : await encryptDiscordToken(tokens.refreshToken, tokenKey),
  };
}

interface ValidTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
  refreshed: boolean;
}

async function validTokensForRow(
  row: DiscordRoleConnectionRow,
  config: DiscordOAuthConfig,
  options: { forceRefresh?: boolean; now?: Date } = {},
): Promise<ValidTokens> {
  const now = options.now ?? new Date();
  const expiresAt = new Date(row.tokenExpiresAt);
  const stillValid =
    !options.forceRefresh &&
    expiresAt.getTime() > now.getTime() + REFRESH_MARGIN_MS;

  if (stillValid) {
    return {
      accessToken: await decryptDiscordToken(row.accessToken, config.tokenKey),
      refreshToken: row.refreshToken
        ? await decryptDiscordToken(row.refreshToken, config.tokenKey)
        : null,
      expiresAt,
      scope: row.scope,
      refreshed: false,
    };
  }

  if (!row.refreshToken) throw new DiscordReauthRequired();
  const refreshToken = await decryptDiscordToken(
    row.refreshToken,
    config.tokenKey,
  );
  let refreshed: DiscordTokens;
  try {
    refreshed = await refreshDiscordAccessToken({
      refreshToken,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
  } catch (error) {
    if (
      error instanceof DiscordApiError &&
      (error.status === 400 ||
        error.status === 401 ||
        error.code === "invalid_grant")
    ) {
      throw new DiscordReauthRequired();
    }
    throw error;
  }
  const nextRefresh = refreshed.refreshToken ?? refreshToken;
  return {
    accessToken: refreshed.accessToken,
    refreshToken: nextRefresh,
    expiresAt: new Date(now.getTime() + refreshed.expiresInSeconds * 1000),
    scope: refreshed.scope || row.scope,
    refreshed: true,
  };
}

async function pushMetadata(input: {
  accessToken: string;
  applicationId: string;
  platformUsername: string;
  decision: DiscordAccessDecision;
}): Promise<void> {
  await updateDiscordRoleConnection({
    accessToken: input.accessToken,
    applicationId: input.applicationId,
    payload: buildDiscordRoleConnectionPayload({
      platformUsername: input.platformUsername,
      rank: input.decision.rank,
      verified: input.decision.verified,
    }),
  });
}

async function pushWithRefreshRetry(input: {
  row: DiscordRoleConnectionRow;
  config: DiscordOAuthConfig;
  identityName: string;
  decision: DiscordAccessDecision;
  now: Date;
}): Promise<ValidTokens> {
  let tokens = await validTokensForRow(input.row, input.config, {
    now: input.now,
  });
  try {
    await pushMetadata({
      accessToken: tokens.accessToken,
      applicationId: input.config.clientId,
      platformUsername: input.identityName,
      decision: input.decision,
    });
    return tokens;
  } catch (error) {
    if (!(error instanceof DiscordApiError) || error.status !== 401) {
      throw error;
    }
    // A token can be revoked/changed before its nominal expiry; refresh once
    // and retry before giving up.
    tokens = await validTokensForRow(input.row, input.config, {
      forceRefresh: true,
      now: input.now,
    });
    await pushMetadata({
      accessToken: tokens.accessToken,
      applicationId: input.config.clientId,
      platformUsername: input.identityName,
      decision: input.decision,
    });
    return tokens;
  }
}

async function persistTokenRefresh(
  row: DiscordRoleConnectionRow,
  tokens: ValidTokens,
  config: DiscordOAuthConfig,
): Promise<void> {
  if (!tokens.refreshed) return;
  const encrypted = await encryptTokens(
    { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
    config.tokenKey,
  );
  await updateDiscordRoleConnectionRow(row.discordId, {
    accessToken: encrypted.accessToken,
    refreshToken: encrypted.refreshToken,
    tokenExpiresAt: tokens.expiresAt,
    scope: tokens.scope,
  });
}

export type DiscordSyncResult =
  | { status: "synced"; rank: DiscordTierRank; verified: boolean }
  | { status: "reauth" }
  | { status: "unlinked" }
  | { status: "not_configured" }
  | { status: "error"; error: string };

function tagFailure(operation: string, error: unknown) {
  Sentry.captureException(error, {
    tags: { area: "discord-role", operation },
  });
  console.error(`[discord-role] ${operation} failed`, error);
}

/**
 * Callback entry point: stores the fresh OAuth tokens for a linked account
 * and pushes the current subscription tier to Discord.
 */
export async function completeDiscordVerification(input: {
  discordId: string;
  identity: { id: string; name: string; email: string };
  tokens: DiscordTokens;
  overview: AccountSubscriptionOverview;
  now?: Date;
}): Promise<
  | { ok: true; rank: DiscordTierRank; verified: boolean }
  | { ok: false; error: string }
> {
  const config = discordOAuthConfig();
  if (!config) return { ok: false, error: "not_configured" };
  const now = input.now ?? new Date();
  const decision = decideDiscordAccess(input.overview, now.getTime());
  const payload = buildDiscordRoleConnectionPayload({
    platformUsername: input.identity.name,
    rank: decision.rank,
    verified: decision.verified,
  });
  const encrypted = await encryptTokens(
    { accessToken: input.tokens.accessToken, refreshToken: input.tokens.refreshToken },
    config.tokenKey,
  );
  const expiresAt = new Date(now.getTime() + input.tokens.expiresInSeconds * 1000);

  // One Discord account per website account: drop a stale row if Better Auth
  // now links a different Discord id.
  const existingForUser = await findDiscordRoleConnectionByUserId(input.identity.id);
  if (existingForUser && existingForUser.discordId !== input.discordId) {
    await deleteDiscordRoleConnectionByDiscordId(existingForUser.discordId);
  }

  let synced = false;
  let lastError: string | null = null;
  try {
    await pushMetadata({
      accessToken: input.tokens.accessToken,
      applicationId: config.clientId,
      platformUsername: input.identity.name,
      decision,
    });
    synced = true;
  } catch (error) {
    lastError =
      error instanceof DiscordApiError
        ? `Discord rejected the role update (HTTP ${error.status}).`
        : "Discord role update failed.";
    tagFailure("completeDiscordVerification", error);
  }

  await upsertDiscordRoleConnection({
    discordId: input.discordId,
    userId: input.identity.id,
    accessToken: encrypted.accessToken,
    refreshToken: encrypted.refreshToken,
    tokenExpiresAt: expiresAt,
    scope: input.tokens.scope,
    platformUsername: payload.platform_username,
    tierRank: synced ? decision.rank : 0,
    verified: synced ? decision.verified : false,
    roleSyncedAt: synced ? now : null,
    lastError,
  });

  if (!synced) return { ok: false, error: "sync" };
  return { ok: true, rank: decision.rank, verified: decision.verified };
}

/**
 * Recomputes subscription access for one stored authorization and updates
 * Discord. Refreshes tokens when needed and clears metadata for accounts that
 * were unlinked from the website.
 */
export async function syncDiscordRoleConnectionRow(
  row: DiscordRoleConnectionRow,
  now = new Date(),
): Promise<DiscordSyncResult> {
  const config = discordOAuthConfig();
  if (!config) return { status: "not_configured" };

  const identity = await findLinkedIdentityByDiscordId(row.discordId);

  if (!identity) {
    // The website account is no longer linked to this Discord user. Clear the
    // metadata so Discord removes its roles, then stop tracking the row.
    try {
      const tokens = await validTokensForRow(row, config, { now });
      await pushMetadata({
        accessToken: tokens.accessToken,
        applicationId: config.clientId,
        platformUsername: row.platformUsername ?? "",
        decision: { rank: 0, tier: "none", verified: false },
      });
    } catch (error) {
      tagFailure("clearUnlinkedRoleConnection", error);
    } finally {
      await deleteDiscordRoleConnectionByDiscordId(row.discordId);
    }
    return { status: "unlinked" };
  }

  const overview = await loadSubscriptionOverviewForIdentity({
    id: identity.userId,
    name: identity.name,
    email: identity.email,
  });
  if (!overview.configured) return { status: "not_configured" };
  if (overview.error) {
    await updateDiscordRoleConnectionRow(row.discordId, {
      lastError: "Subscription lookup failed; will retry.",
    });
    return { status: "error", error: "subscription_lookup" };
  }

  const decision = decideDiscordAccess(overview, now.getTime());
  const payload = buildDiscordRoleConnectionPayload({
    platformUsername: identity.name,
    rank: decision.rank,
    verified: decision.verified,
  });

  try {
    const tokens = await pushWithRefreshRetry({
      row,
      config,
      identityName: identity.name,
      decision,
      now,
    });
    if (tokens.refreshed) {
      await persistTokenRefresh(row, tokens, config);
    }
    await updateDiscordRoleConnectionRow(row.discordId, {
      userId: identity.userId,
      platformUsername: payload.platform_username,
      tierRank: decision.rank,
      verified: decision.verified,
      roleSyncedAt: now,
      lastError: null,
    });
    return {
      status: "synced",
      rank: decision.rank,
      verified: decision.verified,
    };
  } catch (error) {
    if (error instanceof DiscordReauthRequired) {
      await deleteDiscordRoleConnectionByDiscordId(row.discordId);
      return { status: "reauth" };
    }
    if (
      error instanceof DiscordApiError &&
      (error.status === 401 || error.status === 403)
    ) {
      await deleteDiscordRoleConnectionByDiscordId(row.discordId);
      return { status: "reauth" };
    }
    const message =
      error instanceof DiscordApiError
        ? `Discord role update failed (HTTP ${error.status}); will retry.`
        : "Discord role update failed; will retry.";
    tagFailure("syncDiscordRoleConnectionRow", error);
    await updateDiscordRoleConnectionRow(row.discordId, { lastError: message });
    return { status: "error", error: "sync" };
  }
}

/** Best-effort sync for the Discord account linked to a website user. */
export async function syncDiscordRoleConnectionForUser(
  userId: string,
  now = new Date(),
): Promise<DiscordSyncResult> {
  if (!discordRoleConfigured()) return { status: "not_configured" };
  try {
    const identity = await findLinkedIdentityByUserId(userId);
    const row = await findDiscordRoleConnectionByUserId(userId);
    if (!row) return { status: "unlinked" };
    if (!identity || identity.discordId !== row.discordId) {
      // The stored authorization belongs to an older Discord link; clearing
      // it will fail verification lookup and delete the row.
      const stale = await findDiscordRoleConnectionByDiscordId(row.discordId);
      if (stale) await syncDiscordRoleConnectionRow(stale, now);
      return { status: "unlinked" };
    }
    return await syncDiscordRoleConnectionRow(row, now);
  } catch (error) {
    tagFailure("syncDiscordRoleConnectionForUser", error);
    return { status: "error", error: "sync" };
  }
}

/**
 * Before Better Auth removes the Discord account link, revoke Discord roles
 * by pushing zero metadata with the stored token and drop the row.
 */
export async function clearDiscordRoleConnectionForUser(
  userId: string,
): Promise<void> {
  try {
    const row = await findDiscordRoleConnectionByUserId(userId);
    if (!row) return;
    const config = discordOAuthConfig();
    if (config) {
      try {
        const now = new Date();
        const tokens = await validTokensForRow(row, config, { now });
        await pushMetadata({
          accessToken: tokens.accessToken,
          applicationId: config.clientId,
          platformUsername: row.platformUsername ?? "",
          decision: { rank: 0, tier: "none", verified: false },
        });
      } catch (error) {
        tagFailure("clearDiscordRoleConnectionForUser", error);
      }
    }
    await deleteDiscordRoleConnectionByDiscordId(row.discordId);
  } catch (error) {
    // Unlinking the website account must not fail because Discord is down;
    // the reconciliation job cleans up rows whose link is gone.
    tagFailure("clearDiscordRoleConnectionForUser", error);
  }
}

export async function syncAllDiscordRoleConnections(
  now = new Date(),
  limit = 100,
): Promise<{
  processed: number;
  synced: number;
  reauth: number;
  unlinked: number;
  errors: number;
}> {
  const result = { processed: 0, synced: 0, reauth: 0, unlinked: 0, errors: 0 };
  if (!discordRoleConfigured()) return result;
  const rows = await listDiscordRoleConnections(limit);
  for (const row of rows) {
    result.processed += 1;
    try {
      const outcome = await syncDiscordRoleConnectionRow(row, now);
      if (outcome.status === "synced") result.synced += 1;
      else if (outcome.status === "reauth") result.reauth += 1;
      else if (outcome.status === "unlinked") result.unlinked += 1;
      else if (outcome.status === "error") result.errors += 1;
    } catch (error) {
      result.errors += 1;
      tagFailure("syncAllDiscordRoleConnections", error);
    }
  }
  return result;
}

/** Dashboard status for the Connections panel. */
export async function getDiscordRoleStatus(
  discordId: string | null,
  userId: string,
): Promise<DiscordRoleStatus> {
  const configured = discordRoleConfigured();
  if (!discordId) {
    return { ...EMPTY_DISCORD_ROLE_STATUS, configured, linked: false };
  }
  try {
    const row = await findDiscordRoleConnectionByUserId(userId);
    if (!row || row.discordId !== discordId) {
      return {
        ...EMPTY_DISCORD_ROLE_STATUS,
        configured,
        linked: true,
        authorized: false,
      };
    }
    return {
      configured,
      linked: true,
      authorized: configured,
      rank: row.tierRank as DiscordTierRank,
      tier: discordTierFromRank(row.tierRank),
      verified: row.verified,
      platformUsername: row.platformUsername,
      lastSyncedAt: row.roleSyncedAt
        ? new Date(row.roleSyncedAt).toISOString()
        : null,
      error: row.lastError,
    };
  } catch (error) {
    tagFailure("getDiscordRoleStatus", error);
    return {
      ...EMPTY_DISCORD_ROLE_STATUS,
      configured,
      linked: true,
      error: "Could not read Discord verification status.",
    };
  }
}

/** Human-readable tier for server logs. */
export function describeDiscordTier(rank: DiscordTierRank): string {
  return discordTierLabel(discordTierFromRank(rank));
}
