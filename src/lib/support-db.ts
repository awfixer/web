import "server-only";

import { neon } from "@neondatabase/serverless";
import { and, asc, count, desc, eq, gt, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { env } from "virtual:solid-env/server";

import { supportMessage, supportTicket } from "./support-schema";
import type {
  SupportMessageDirection,
  SupportMessageSource,
  SupportMessageView,
  SupportTicketView,
} from "./support-types";

const supportDb = drizzle(neon(env.DATABASE_URL), {
  schema: { supportTicket, supportMessage },
});

type TicketRow = typeof supportTicket.$inferSelect;
type MessageRow = typeof supportMessage.$inferSelect;

function iso(value: Date | string | null | undefined): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return new Date(0).toISOString();
}

function direction(value: string): SupportMessageDirection {
  return value === "support" ? "support" : "user";
}

function source(value: string): SupportMessageSource {
  return value === "email" ? "email" : "web";
}

function mapMessage(row: MessageRow): SupportMessageView {
  return {
    id: row.id,
    direction: direction(row.direction),
    source: source(row.source),
    body: row.body,
    createdAt: iso(row.createdAt),
  };
}

function mapTickets(
  tickets: TicketRow[],
  messages: MessageRow[],
): SupportTicketView[] {
  const byTicket = new Map<string, SupportMessageView[]>();
  for (const row of messages) {
    const list = byTicket.get(row.ticketId) ?? [];
    list.push(mapMessage(row));
    byTicket.set(row.ticketId, list);
  }
  return tickets.map((ticket) => {
    const thread = byTicket.get(ticket.id) ?? [];
    const last = thread[thread.length - 1];
    return {
      id: ticket.id,
      ref: ticket.ref,
      subject: ticket.subject,
      status: last?.direction === "support" ? "answered" : "open",
      createdAt: iso(ticket.createdAt),
      updatedAt: iso(ticket.updatedAt),
      messages: thread,
    };
  });
}

export async function listSupportTickets(
  userId: string,
): Promise<SupportTicketView[]> {
  const tickets = await supportDb
    .select()
    .from(supportTicket)
    .where(eq(supportTicket.userId, userId))
    .orderBy(desc(supportTicket.updatedAt));
  if (tickets.length === 0) return [];

  const messages = await supportDb
    .select()
    .from(supportMessage)
    .where(
      inArray(
        supportMessage.ticketId,
        tickets.map((ticket) => ticket.id),
      ),
    )
    .orderBy(asc(supportMessage.createdAt), asc(supportMessage.id));
  return mapTickets(tickets, messages);
}

export async function countSupportTickets(userId: string): Promise<number> {
  const [row] = await supportDb
    .select({ value: count() })
    .from(supportTicket)
    .where(eq(supportTicket.userId, userId));
  return Number(row?.value ?? 0);
}

export async function insertSupportTicket(input: {
  id: string;
  ref: string;
  userId: string;
  replyToken: string;
  subject: string;
  body: string;
  messageId: string;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  // One Neon HTTP batch = one transaction: the ticket row and its opening
  // message are stored together or not at all (no empty-thread tickets).
  await supportDb.batch([
    supportDb.insert(supportTicket).values({
      id: input.id,
      ref: input.ref,
      userId: input.userId,
      replyToken: input.replyToken,
      subject: input.subject,
      createdAt: now,
      updatedAt: now,
    }),
    supportDb.insert(supportMessage).values({
      id: input.messageId,
      ticketId: input.id,
      direction: "user",
      source: "web",
      body: input.body,
      createdAt: now,
    }),
  ]);
}

export async function existingSupportEmailIds(
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await supportDb
    .select({ emailMessageId: supportMessage.emailMessageId })
    .from(supportMessage)
    .where(inArray(supportMessage.emailMessageId, [...ids]));
  return new Set(
    rows
      .map((row) => row.emailMessageId)
      .filter((value): value is string => typeof value === "string"),
  );
}

export async function findSupportTicketForUser(
  ticketId: string,
  userId: string,
): Promise<TicketRow | null> {
  const rows = await supportDb
    .select()
    .from(supportTicket)
    .where(
      and(eq(supportTicket.id, ticketId), eq(supportTicket.userId, userId)),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function findSupportTicketByToken(
  token: string,
): Promise<TicketRow | null> {
  const rows = await supportDb
    .select()
    .from(supportTicket)
    .where(eq(supportTicket.replyToken, token))
    .limit(1);
  return rows[0] ?? null;
}

export async function findSupportTicketByRef(
  ref: string,
): Promise<TicketRow | null> {
  const rows = await supportDb
    .select()
    .from(supportTicket)
    .where(eq(supportTicket.ref, ref))
    .limit(1);
  return rows[0] ?? null;
}

export async function insertSupportReply(input: {
  id: string;
  ticketId: string;
  body: string;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  await supportDb.batch([
    supportDb.insert(supportMessage).values({
      id: input.id,
      ticketId: input.ticketId,
      direction: "user",
      source: "web",
      body: input.body,
      createdAt: now,
    }),
    supportDb
      .update(supportTicket)
      .set({ updatedAt: now })
      .where(eq(supportTicket.id, input.ticketId)),
  ]);
}

/**
 * Count this account's web+email replies in the trailing day. Used to keep a
 * hostile signed-in account from email-bombing the owner inbox through the
 * (per-reply) support notification.
 */
export async function countRecentSupportReplies(
  userId: string,
  since: Date,
): Promise<number> {
  const [row] = await supportDb
    .select({ value: count() })
    .from(supportMessage)
    .innerJoin(supportTicket, eq(supportTicket.id, supportMessage.ticketId))
    .where(
      and(
        eq(supportTicket.userId, userId),
        eq(supportMessage.direction, "user"),
        gt(supportMessage.createdAt, since),
      ),
    );
  return Number(row?.value ?? 0);
}

/**
 * Store an owner reply received by email. The unique email_message_id index
 * makes Resend webhook retries a no-op instead of duplicating the response.
 */
export async function insertSupportEmailReply(input: {
  id: string;
  ticketId: string;
  body: string;
  emailMessageId: string;
  createdAt?: Date;
}): Promise<boolean> {
  const createdAt = input.createdAt ?? new Date();
  const inserted = await supportDb
    .insert(supportMessage)
    .values({
      id: input.id,
      ticketId: input.ticketId,
      direction: "support",
      source: "email",
      body: input.body,
      emailMessageId: input.emailMessageId,
      createdAt,
    })
    .onConflictDoNothing({ target: supportMessage.emailMessageId })
    .returning({ id: supportMessage.id });
  if (inserted.length === 0) return false;
  await supportDb
    .update(supportTicket)
    .set({ updatedAt: createdAt })
    .where(eq(supportTicket.id, input.ticketId));
  return true;
}
