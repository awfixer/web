import "server-only";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import { createNeonClient } from "../server/neon";
import { accountNotificationPreferences } from "./notification-schema";

export interface StoredNotificationPreferences {
  productUpdates: boolean;
  newsletter: boolean;
  podUpdates: boolean;
}

const notificationDb = drizzle(createNeonClient(), {
  schema: { accountNotificationPreferences },
});

export async function findNotificationPreferences(
  userId: string,
): Promise<StoredNotificationPreferences | null> {
  const rows = await notificationDb
    .select()
    .from(accountNotificationPreferences)
    .where(eq(accountNotificationPreferences.userId, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    productUpdates: row.productUpdates,
    newsletter: row.newsletter,
    podUpdates: row.podUpdates,
  };
}

export async function upsertNotificationPreferences(
  userId: string,
  preferences: StoredNotificationPreferences,
) {
  await notificationDb
    .insert(accountNotificationPreferences)
    .values({
      userId,
      ...preferences,
    })
    .onConflictDoUpdate({
      target: accountNotificationPreferences.userId,
      set: {
        ...preferences,
        updatedAt: new Date(),
      },
    });
}
