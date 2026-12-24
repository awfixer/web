import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

import { user } from "./auth-schema";

// One Discord Linked Roles authorization per Discord user. Tokens are
// AES-256-GCM encrypted (src/server/discord-token-crypto.ts). Rows are only
// created after the Discord account is linked to a Better Auth user.
export const discordRoleConnection = pgTable(
  "discord_role_connections",
  {
    discordId: text("discord_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    scope: text("scope").default("").notNull(),
    platformUsername: text("platform_username"),
    tierRank: integer("tier_rank").default(0).notNull(),
    verified: boolean("verified").default(false).notNull(),
    roleSyncedAt: timestamp("role_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("discord_role_connections_user_id_idx").on(table.userId),
    index("discord_role_connections_updated_at_idx").on(table.updatedAt),
  ],
);

export const discordRoleConnectionRelations = relations(
  discordRoleConnection,
  ({ one }) => ({
    user: one(user, {
      fields: [discordRoleConnection.userId],
      references: [user.id],
    }),
  }),
);
