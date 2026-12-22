import "server-only";

import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import { env } from "virtual:solid-env/server";
import { accountCart } from "./shop-schema";

const shopDb = drizzle(neon(env.DATABASE_URL), {
  schema: { accountCart },
});

export type AccountCartRow = typeof accountCart.$inferSelect;

export async function findAccountCart(userId: string) {
  const rows = await shopDb
    .select()
    .from(accountCart)
    .where(eq(accountCart.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertAccountCart(
  userId: string,
  medusaCartId: string,
  medusaCustomerId: string | null = null,
) {
  await shopDb
    .insert(accountCart)
    .values({ userId, medusaCartId, medusaCustomerId })
    // Only caller is fresh-cart creation, and the first cart wins: if another
    // isolate provisioned a cart between our read and this write, keep its
    // row instead of silently swapping carts out from under it.
    .onConflictDoNothing({ target: accountCart.userId });
}

export async function deleteAccountCart(userId: string) {
  await shopDb.delete(accountCart).where(eq(accountCart.userId, userId));
}
