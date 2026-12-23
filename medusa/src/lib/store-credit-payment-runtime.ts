/**
 * Shared identifiers for the store-credit payment provider and the ledger
 * entries it writes. The provider is registered inside the Payment module;
 * `medusa-config.ts` adds `store_credit`, `query`, and `locking` to that
 * module's dependencies so the provider can resolve them from its cradle.
 */
export const STORE_CREDIT_PROVIDER_ID = "pp_store_credit";
export const STORE_CREDIT_PROVIDER_IDENTIFIER = "store_credit";
export const STORE_CREDIT_PAYMENT_REFERENCE = "subscription_payment";
export const STORE_CREDIT_REFUND_REFERENCE = "subscription_refund";
