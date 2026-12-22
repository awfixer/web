import { relations } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { user } from "./auth-schema";

// One support ticket belongs to one Better Auth account. `replyToken` is the
// unguessable part of the Reply-To address on emails sent to the site owner;
// replies arriving at ticket+<token>@<reply-domain> are matched back to this
// row. `emailMessageId` on messages is the Resend inbound email id and makes
// webhook retries idempotent.
export const supportTicket = pgTable(
  "support_ticket",
  {
    id: text("id").primaryKey(),
    ref: text("ref").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    replyToken: text("reply_token").notNull(),
    subject: text("subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("support_ticket_ref_unique").on(table.ref),
    uniqueIndex("support_ticket_reply_token_unique").on(table.replyToken),
    index("support_ticket_user_id_idx").on(table.userId),
  ],
);

export const supportMessage = pgTable(
  "support_message",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => supportTicket.id, { onDelete: "cascade" }),
    direction: text("direction").notNull(),
    body: text("body").notNull(),
    source: text("source").notNull(),
    emailMessageId: text("email_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("support_message_ticket_id_idx").on(table.ticketId),
    uniqueIndex("support_message_email_message_id_unique").on(
      table.emailMessageId,
    ),
  ],
);

export const supportTicketRelations = relations(supportTicket, ({ one, many }) => ({
  user: one(user, {
    fields: [supportTicket.userId],
    references: [user.id],
  }),
  messages: many(supportMessage),
}));

export const supportMessageRelations = relations(supportMessage, ({ one }) => ({
  ticket: one(supportTicket, {
    fields: [supportMessage.ticketId],
    references: [supportTicket.id],
  }),
}));
