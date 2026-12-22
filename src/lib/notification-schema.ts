import { relations } from "drizzle-orm";
import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth-schema";

export const accountNotificationPreferences = pgTable(
  "account_notification_preferences",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    productUpdates: boolean("product_updates").default(false).notNull(),
    newsletter: boolean("newsletter").default(false).notNull(),
    podUpdates: boolean("pod_updates").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
);

export const accountNotificationPreferencesRelations = relations(
  accountNotificationPreferences,
  ({ one }) => ({
    user: one(user, {
      fields: [accountNotificationPreferences.userId],
      references: [user.id],
    }),
  }),
);
