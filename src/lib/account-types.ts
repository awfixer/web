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

export interface AccountSubscription {
  reference: string;
  status: string;
  createdAt: string | null;
  productTitle: string | null;
  variantTitle: string | null;
  thumbnail: string | null;
  frequencyLabel: string;
  nextRenewalAt: string | null;
  skipNextCycle: boolean;
  isTrial: boolean;
  trialEndsAt: string | null;
  unitPrice: number | null;
  currencyCode: string | null;
}

export interface AccountSubscriptionsView {
  configured: boolean;
  subscriptions: AccountSubscription[];
  error?: string;
}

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
