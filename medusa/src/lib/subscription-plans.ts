export const SUBSCRIPTION_TIERS = [
  {
    tier: "base",
    handle: "base",
    title: "Base",
    price: 5,
    description: "The Base membership, billed monthly.",
  },
  {
    tier: "pro",
    handle: "pro",
    title: "Pro",
    price: 25,
    description: "The Pro membership, billed monthly.",
  },
  {
    tier: "max",
    handle: "max",
    title: "Max",
    price: 100,
    description: "The Max membership, billed monthly.",
  },
] as const;

export type SubscriptionTier = (typeof SUBSCRIPTION_TIERS)[number]["tier"];

export const SUBSCRIPTION_TIER_VALUES = SUBSCRIPTION_TIERS.map(
  (plan) => plan.tier,
) as [SubscriptionTier, ...SubscriptionTier[]];

export function subscriptionTierForHandle(
  handle: string | null | undefined,
): SubscriptionTier | null {
  if (!handle) return null;
  const normalized = handle.trim().toLowerCase();
  return (
    SUBSCRIPTION_TIERS.find((plan) => plan.handle === normalized)?.tier ?? null
  );
}

export function subscriptionTierForProduct(input: {
  handle?: string | null;
  metadata?: Record<string, unknown> | null;
}): SubscriptionTier | null {
  const fromMetadata = input.metadata?.subscription_tier;
  if (
    typeof fromMetadata === "string" &&
    SUBSCRIPTION_TIERS.some((plan) => plan.tier === fromMetadata)
  ) {
    return fromMetadata as SubscriptionTier;
  }
  return subscriptionTierForHandle(input.handle);
}

export function isSubscriptionProduct(input: {
  handle?: string | null;
  metadata?: Record<string, unknown> | null;
}): boolean {
  return (
    input.metadata?.subscription_plan === true ||
    subscriptionTierForProduct(input) !== null
  );
}
