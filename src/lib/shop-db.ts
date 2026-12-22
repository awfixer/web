import "server-only";

import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import { env } from "virtual:solid-env/server";
import { accountCart } from "./shop-schema";

const shopDb = drizzle(neon(env.DATABASE_URL), {
  schema: { accountCart },
});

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
    .onConflictDoUpdate({
      target: accountCart.userId,
      set: {
        medusaCartId,
        ...(medusaCustomerId ? { medusaCustomerId } : {}),
        updatedAt: new Date(),
      },
    });
}

export async function deleteAccountCart(userId: string) {
  await shopDb.delete(accountCart).where(eq(accountCart.userId, userId));
}
