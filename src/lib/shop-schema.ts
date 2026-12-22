import { relations } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./auth-schema";

// One Medusa cart per Better Auth account. The cart id is kept server-side and
// is only ever loaded after checking the Better Auth session, so a cart cannot
// be loaded (or guessed) without an account.
export const accountCart = pgTable("account_cart", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  medusaCartId: text("medusa_cart_id").notNull(),
  medusaCustomerId: text("medusa_customer_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const accountCartRelations = relations(accountCart, ({ one }) => ({
  user: one(user, {
    fields: [accountCart.userId],
    references: [user.id],
  }),
}));
