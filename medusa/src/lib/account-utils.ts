import { Modules } from "@medusajs/framework/utils";
import type { MedusaContainer } from "@medusajs/framework/types";

export interface StoreAccountRequest {
  accountId: string;
  email: string;
  limit?: number;
  offset?: number;
}

/** Normalises Medusa BigNumber/string/number values to a plain JS number. */
export function toNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === "object" && "numeric" in value) {
    return toNumber((value as { numeric?: unknown }).numeric);
  }
  return 0;
}

/** Normalises Date/string timestamps to ISO strings, or null when invalid. */
export function toIsoString(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Finds Medusa customers matching the verified Better Auth email. Medusa
 * stores emails verbatim and admin-created ("guest") customers can coexist
 * with storefront ("account") customers for the same address, so match
 * case-insensitively and return every match. Callers scope reads by these
 * ids instead of assuming one customer exists.
 */
export async function resolveAccountCustomerIds(
  container: MedusaContainer,
  email: string,
): Promise<string[]> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return [];

  const customerService = container.resolve(Modules.CUSTOMER);
  const customers = await customerService.listCustomers({
    email: { $ilike: normalized },
  });

  return customers
    .filter(
      (customer: { email?: string | null }) =>
        customer.email?.trim().toLowerCase() === normalized,
    )
    .map((customer: { id: string }) => customer.id);
}
