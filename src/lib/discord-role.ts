// Client-safe Discord Linked Roles types and pure derivation rules shared by
// the verification flow, the sync cron, and the Connections panel.

import type {
  AccountSubscription,
  AccountSubscriptionOverview,
  SubscriptionTier,
} from "./account-types";

export const DISCORD_ROLE_PLATFORM_NAME = "acw.rest";
export const DISCORD_ROLE_PLATFORM_FALLBACK = "acw member";
/** past_due subscriptions keep access for this long after the failed renewal. */
export const DISCORD_PAST_DUE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export type DiscordTier = "none" | SubscriptionTier;
export type DiscordTierRank = 0 | 1 | 2 | 3;

export const DISCORD_TIER_RANK: Record<DiscordTier, DiscordTierRank> = {
  none: 0,
  base: 1,
  pro: 2,
  max: 3,
};

export function discordTierFromRank(rank: number): DiscordTier {
  if (rank === 1) return "base";
  if (rank === 2) return "pro";
  if (rank === 3) return "max";
  return "none";
}

export function discordTierLabel(tier: DiscordTier): string {
  switch (tier) {
    case "base":
      return "Base";
    case "pro":
      return "Pro";
    case "max":
      return "Max";
    default:
      return "Not subscribed";
  }
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function subscriptionQualifies(
  subscription: AccountSubscription,
  now: number,
  graceMs: number,
): boolean {
  if (subscription.status === "active") return true;
  if (subscription.status === "past_due") {
    // Reorder leaves nextRenewalAt at the failed renewal due date until the
    // payment recovers, so it anchors the grace window.
    const anchor =
      parseTimestamp(subscription.nextRenewalAt) ??
      parseTimestamp(subscription.lastRenewalAt);
    return anchor !== null && now <= anchor + graceMs;
  }
  return false;
}

export interface DiscordAccessDecision {
  rank: DiscordTierRank;
  tier: DiscordTier;
  verified: boolean;
}

/**
 * Highest active (or past_due within grace) subscription tier. paused,
 * canceled, and expired past_due subscriptions grant nothing.
 */
export function decideDiscordAccess(
  overview: Pick<AccountSubscriptionOverview, "subscriptions">,
  now = Date.now(),
  graceMs = DISCORD_PAST_DUE_GRACE_MS,
): DiscordAccessDecision {
  let rank: DiscordTierRank = 0;
  for (const subscription of overview.subscriptions) {
    if (!subscription.tier) continue;
    if (!subscriptionQualifies(subscription, now, graceMs)) continue;
    const candidate = DISCORD_TIER_RANK[subscription.tier];
    if (candidate > rank) rank = candidate;
  }
  return {
    rank,
    tier: discordTierFromRank(rank),
    verified: rank > 0,
  };
}

export function discordPlatformUsername(
  name: string | null | undefined,
): string {
  const cleaned = (name ?? "").replace(/\s+/g, " ").trim();
  const chosen = cleaned.length > 0 ? cleaned : DISCORD_ROLE_PLATFORM_FALLBACK;
  return chosen.slice(0, 100);
}

export interface DiscordRoleConnectionPayload {
  platform_name: string;
  platform_username: string;
  metadata: {
    tier: string;
    verified: string;
  };
}

export function buildDiscordRoleConnectionPayload(input: {
  platformUsername: string | null | undefined;
  rank: DiscordTierRank;
  verified: boolean;
}): DiscordRoleConnectionPayload {
  return {
    platform_name: DISCORD_ROLE_PLATFORM_NAME,
    platform_username: discordPlatformUsername(input.platformUsername),
    metadata: {
      tier: String(input.rank),
      verified: input.verified ? "1" : "0",
    },
  };
}

/**
 * Application metadata schema registered with Discord
 * (PUT /applications/{id}/role-connections/metadata). The IDs mirror Discord's
 * ApplicationRoleConnectionMetadataType enum:
 * 3 = INTEGER_EQUAL, 7 = BOOLEAN_EQUAL.
 */
export const DISCORD_ROLE_METADATA_SCHEMA = [
  {
    type: 7,
    key: "verified",
    name: "Active membership",
    description: "Has an active acw.rest subscription",
  },
  {
    type: 3,
    key: "tier",
    name: "Subscription tier",
    description: "Subscription tier: 0 none, 1 Base, 2 Pro, 3 Max",
  },
] as const;

export interface DiscordRoleStatus {
  configured: boolean;
  linked: boolean;
  authorized: boolean;
  rank: DiscordTierRank;
  tier: DiscordTier;
  verified: boolean;
  platformUsername: string | null;
  lastSyncedAt: string | null;
  error: string | null;
}

export const EMPTY_DISCORD_ROLE_STATUS: DiscordRoleStatus = {
  configured: false,
  linked: false,
  authorized: false,
  rank: 0,
  tier: "none",
  verified: false,
  platformUsername: null,
  lastSyncedAt: null,
  error: null,
};

export const DISCORD_ROLE_STATE_COOKIE = "acw_discord_role_state";
export const DISCORD_ROLE_STATE_MAX_AGE_SECONDS = 600;
export const DISCORD_ROLE_SCOPE = "identify role_connections.write";
