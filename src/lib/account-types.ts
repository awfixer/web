// Client-safe account commerce DTOs. Medusa ids and customer email are kept
// server-side; the browser receives only the display shape.

export interface AccountStoreCreditTransaction {
  type: "credit" | "debit";
  amount: number;
  note: string | null;
  reference: string | null;
  referenceId: string | null;
  createdAt: string | null;
}

export interface AccountStoreCreditAccount {
  currencyCode: string;
  balance: number;
  credits: number;
  debits: number;
  createdAt: string | null;
  updatedAt: string | null;
  transactions: AccountStoreCreditTransaction[];
}

export interface AccountStoreCreditView {
  configured: boolean;
  accounts: AccountStoreCreditAccount[];
  error?: string;
}

export interface AccountOrderItem {
  title: string;
  variantTitle: string | null;
  quantity: number;
  total: number;
  thumbnail: string | null;
}

export interface AccountOrder {
  displayId: string | null;
  createdAt: string | null;
  status: string;
  paymentStatus: string | null;
  fulfillmentStatus: string | null;
  currencyCode: string;
  total: number;
  subtotal: number;
  shippingTotal: number;
  taxTotal: number;
  discountTotal: number;
  itemCount: number;
  items: AccountOrderItem[];
}

export interface AccountOrdersView {
  configured: boolean;
  orders: AccountOrder[];
  count: number;
  limit: number;
  offset: number;
  error?: string;
}

export type SubscriptionTier = "base" | "pro" | "max";
export type SubscriptionFundingType = "store_credit" | "card" | "other";

export interface SubscriptionPlan {
  tier: SubscriptionTier;
  title: string;
  handle: string;
  description: string | null;
  features: string[];
  productId: string | null;
  variantId: string | null;
  variantTitle: string | null;
  price: number | null;
  currencyCode: string;
  intervalLabel: string;
  available: boolean;
}

export interface SubscriptionFunding {
  type: SubscriptionFundingType | null;
  methodId: string | null;
}

export interface SubscriptionScheduledPlan {
  tier: SubscriptionTier | null;
  title: string | null;
  effectiveAt: string | null;
}

export interface SubscriptionPaymentRecovery {
  state: string;
  retryEligible: boolean;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface AccountSubscription {
  id: string;
  reference: string;
  status: string;
  tier: SubscriptionTier | null;
  productTitle: string;
  variantTitle: string | null;
  price: number | null;
  currencyCode: string | null;
  intervalLabel: string;
  createdAt: string | null;
  startedAt: string | null;
  nextRenewalAt: string | null;
  lastRenewalAt: string | null;
  pausedAt: string | null;
  cancelledAt: string | null;
  cancelEffectiveAt: string | null;
  skipNextCycle: boolean;
  isTrial: boolean;
  trialEndsAt: string | null;
  funding: SubscriptionFunding;
  scheduledPlan: SubscriptionScheduledPlan | null;
  paymentRecovery: SubscriptionPaymentRecovery | null;
}

export interface AccountSubscriptionCard {
  id: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
}

export interface AccountSubscriptionStoreCredit {
  id: string;
  currencyCode: string;
  balance: number;
}

export interface AccountSubscriptionOverview {
  configured: boolean;
  plans: SubscriptionPlan[];
  subscriptions: AccountSubscription[];
  storeCreditAccounts: AccountSubscriptionStoreCredit[];
  cards: AccountSubscriptionCard[];
  currencyCode: string;
  paymentProviders: {
    storeCredit: boolean;
    card: boolean;
  };
  error?: string;
}

/**
 * Subscription mutations return their outcome instead of throwing: Solid's
 * production server-function boundary masks uncaught errors as "Internal
 * Server Error", which hides useful messages like an insufficient store-credit
 * balance or a missing saved card.
 */
export type SubscriptionActionResult =
  | { ok: true; overview: AccountSubscriptionOverview }
  | { ok: false; error: string };

export interface AccountGiftCard {
  code: string;
  value: number;
  currencyCode: string;
  status: string;
  expiresAt: string | null;
  note: string | null;
  createdAt: string | null;
}

export interface AccountGiftCardsView {
  configured: boolean;
  giftCards: AccountGiftCard[];
  error?: string;
}

export interface AccountAddress {
  id: string;
  label: string | null;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  countryCode: string | null;
  phone: string | null;
  isDefaultShipping: boolean;
  isDefaultBilling: boolean;
}

export interface AccountAddressInput {
  label: string | null;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  line1: string;
  line2: string | null;
  city: string;
  province: string | null;
  postalCode: string | null;
  countryCode: string;
  phone: string | null;
  isDefaultShipping: boolean;
  isDefaultBilling: boolean;
}

export interface AccountAddressesView {
  configured: boolean;
  addresses: AccountAddress[];
  error?: string;
}

export type AccountPaymentMethodSetupType = "card" | "cashapp";

export interface AccountPasskey {
  id: string;
  name: string | null;
  provider: string | null;
  createdAt: string | null;
  backedUp: boolean;
  deviceType: string;
}

export interface AccountPaymentMethod {
  id: string;
  type: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  holderName: string | null;
  cashtag: string | null;
  isDefault: boolean;
  createdAt: string | null;
}

export interface AccountPaymentMethodsView {
  configured: boolean;
  enabled: boolean;
  paymentMethods: AccountPaymentMethod[];
  error?: string;
}
