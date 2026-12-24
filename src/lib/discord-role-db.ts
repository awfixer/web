import "server-only";

import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";

import { createNeonClient } from "../server/neon";
import { discordRoleConnection } from "./discord-role-schema";

const discordRoleDb = drizzle(createNeonClient(), {
  schema: { discordRoleConnection },
});

export type DiscordRoleConnectionRow =
  typeof discordRoleConnection.$inferSelect;
export type NewDiscordRoleConnection = typeof discordRoleConnection.$inferInsert;

export async function findDiscordRoleConnectionByDiscordId(
  discordId: string,
): Promise<DiscordRoleConnectionRow | null> {
  const rows = await discordRoleDb
    .select()
    .from(discordRoleConnection)
    .where(eq(discordRoleConnection.discordId, discordId))
    .limit(1);
  return rows[0] ?? null;
}

export async function findDiscordRoleConnectionByUserId(
  userId: string,
): Promise<DiscordRoleConnectionRow | null> {
  const rows = await discordRoleDb
    .select()
    .from(discordRoleConnection)
    .where(eq(discordRoleConnection.userId, userId))
    .orderBy(desc(discordRoleConnection.updatedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function listDiscordRoleConnections(
  limit = 100,
): Promise<DiscordRoleConnectionRow[]> {
  return discordRoleDb
    .select()
    .from(discordRoleConnection)
    .orderBy(discordRoleConnection.updatedAt)
    .limit(limit);
}

export async function upsertDiscordRoleConnection(
  values: NewDiscordRoleConnection,
): Promise<void> {
  const now = new Date();
  await discordRoleDb
    .insert(discordRoleConnection)
    .values({ ...values, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: discordRoleConnection.discordId,
      set: {
        userId: values.userId,
        accessToken: values.accessToken,
        refreshToken: values.refreshToken ?? null,
        tokenExpiresAt: values.tokenExpiresAt,
        scope: values.scope ?? "",
        platformUsername: values.platformUsername ?? null,
        tierRank: values.tierRank ?? 0,
        verified: values.verified ?? false,
        roleSyncedAt: values.roleSyncedAt ?? null,
        lastError: values.lastError ?? null,
        updatedAt: now,
      },
    });
}

export async function updateDiscordRoleConnection(
  discordId: string,
  patch: Partial<NewDiscordRoleConnection>,
): Promise<void> {
  await discordRoleDb
    .update(discordRoleConnection)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(discordRoleConnection.discordId, discordId));
}

export async function deleteDiscordRoleConnectionByDiscordId(
  discordId: string,
): Promise<void> {
  await discordRoleDb
    .delete(discordRoleConnection)
    .where(eq(discordRoleConnection.discordId, discordId));
}

export async function deleteDiscordRoleConnectionByUserId(
  userId: string,
): Promise<void> {
  await discordRoleDb
    .delete(discordRoleConnection)
    .where(eq(discordRoleConnection.userId, userId));
}
