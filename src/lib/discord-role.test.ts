import { describe, expect, test } from "vitest";

import type { AccountSubscription, SubscriptionTier } from "./account-types";
import {
  buildDiscordRoleConnectionPayload,
  decideDiscordAccess,
  DISCORD_PAST_DUE_GRACE_MS,
  discordPlatformUsername,
  discordTierFromRank,
  DISCORD_ROLE_METADATA_SCHEMA,
  type DiscordTierRank,
} from "./discord-role";

function subscription(
  overrides: Partial<AccountSubscription> & {
    status: string;
    tier: SubscriptionTier | null;
  },
): AccountSubscription {
  return {
    id: "sub_1",
    reference: "SUB-1",
    productTitle: "Pro",
    variantTitle: "Pro",
    price: 25,
    currencyCode: "usd",
    intervalLabel: "Every 1 month",
    createdAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    nextRenewalAt: "2026-06-01T00:00:00.000Z",
    lastRenewalAt: "2026-05-01T00:00:00.000Z",
    pausedAt: null,
    cancelledAt: null,
    cancelEffectiveAt: null,
    skipNextCycle: false,
    isTrial: false,
    trialEndsAt: null,
    funding: { type: "card", methodId: "pm_1" },
    scheduledPlan: null,
    paymentRecovery: null,
    ...overrides,
  };
}

const NOW = Date.parse("2026-06-02T00:00:00.000Z");

describe("discord subscription access", () => {
  test("active plan maps to its tier rank and verified", () => {
    expect(
      decideDiscordAccess(
        { subscriptions: [subscription({ status: "active", tier: "pro" })] },
        NOW,
      ),
    ).toEqual({ rank: 2, tier: "pro", verified: true });
  });

  test("paused, canceled, and null-tier subscriptions grant nothing", () => {
    const result = decideDiscordAccess(
      {
        subscriptions: [
          subscription({ status: "paused", tier: "max" }),
          subscription({ status: "cancelled", tier: "pro" }),
          subscription({ status: "active", tier: null }),
        ],
      },
      NOW,
    );
    expect(result).toEqual({ rank: 0, tier: "none", verified: false });
  });

  test("past_due keeps access inside the grace window and drops after it", () => {
    const due = "2026-06-01T00:00:00.000Z";
    const inside = decideDiscordAccess(
      {
        subscriptions: [
          subscription({
            status: "past_due",
            tier: "max",
            nextRenewalAt: due,
          }),
        ],
      },
      NOW,
    );
    expect(inside).toEqual({ rank: 3, tier: "max", verified: true });

    const justBeforeExpiry = decideDiscordAccess(
      {
        subscriptions: [
          subscription({ status: "past_due", tier: "base", nextRenewalAt: due }),
        ],
      },
      Date.parse(due) + DISCORD_PAST_DUE_GRACE_MS,
    );
    expect(justBeforeExpiry.verified).toBe(true);

    const expired = decideDiscordAccess(
      {
        subscriptions: [
          subscription({ status: "past_due", tier: "base", nextRenewalAt: due }),
        ],
      },
      Date.parse(due) + DISCORD_PAST_DUE_GRACE_MS + 1,
    );
    expect(expired).toEqual({ rank: 0, tier: "none", verified: false });
  });

  test("past_due without a renewal anchor does not qualify", () => {
    const result = decideDiscordAccess(
      {
        subscriptions: [
          subscription({
            status: "past_due",
            tier: "pro",
            nextRenewalAt: null,
            lastRenewalAt: null,
          }),
        ],
      },
      NOW,
    );
    expect(result.verified).toBe(false);
  });

  test("picks the highest qualifying tier across subscriptions", () => {
    const result = decideDiscordAccess(
      {
        subscriptions: [
          subscription({ id: "a", status: "active", tier: "base" }),
          subscription({ id: "b", status: "active", tier: "max" }),
        ],
      },
      NOW,
    );
    expect(result).toEqual({ rank: 3, tier: "max", verified: true });
  });
});

describe("discord role connection metadata", () => {
  test("rank and tier round-trip", () => {
    for (const rank of [0, 1, 2, 3] as DiscordTierRank[]) {
      expect(discordTierFromRank(rank)).toBe(
        (["none", "base", "pro", "max"] as const)[rank],
      );
    }
    expect(discordTierFromRank(99)).toBe("none");
  });

  test("payload stringifies metadata as Discord requires", () => {
    const payload = buildDiscordRoleConnectionPayload({
      platformUsername: "  Ada   Lovelace ",
      rank: 2,
      verified: true,
    });
    expect(payload).toEqual({
      platform_name: "acw.rest",
      platform_username: "Ada Lovelace",
      metadata: { tier: "2", verified: "1" },
    });

    const none = buildDiscordRoleConnectionPayload({
      platformUsername: null,
      rank: 0,
      verified: false,
    });
    expect(none.metadata).toEqual({ tier: "0", verified: "0" });
    expect(none.platform_username.length).toBeGreaterThan(0);
  });

  test("platform username is clamped and falls back when blank", () => {
    expect(discordPlatformUsername("   ")).toBe("acw member");
    expect(discordPlatformUsername("x".repeat(150))).toHaveLength(100);
  });

  test("metadata schema registers verified and tier with Discord type ids", () => {
    expect(DISCORD_ROLE_METADATA_SCHEMA).toEqual([
      expect.objectContaining({ type: 7, key: "verified" }),
      expect.objectContaining({ type: 3, key: "tier" }),
    ]);
  });
});
