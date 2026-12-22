import { GET } from "@solidjs/web/server-functions";

import { requireAccount } from "../server/account";
import { supportInboxEmails } from "../server/support-config";
import { runSupportEmailPoll } from "../server/support-inbound";
import { sendSupportTicketEmail } from "./email";
import {
  countRecentSupportReplies,
  countSupportTickets,
  findSupportTicketForUser,
  insertSupportReply,
  insertSupportTicket,
  listSupportTickets,
} from "./support-db";
import {
  parseSupportReplyInput,
  parseSupportTicketInput,
  supportReplyToken,
  supportTicketRef,
} from "./support-email";
import type { SupportMutationResult } from "./support-types";

const MAX_TICKETS_PER_ACCOUNT = 100;
// Signed-in accounts can only notify the owner inbox so many times a day;
// the cap is checked before both the message insert and the email send.
const MAX_REPLIES_PER_ACCOUNT_PER_DAY = 50;
// The cron polls every minute; on-demand reads only need to catch up
// occasionally, so one isolate doesn't hit Resend on every /support render.
const POLL_INTERVAL_MS = 15_000;
let lastPollAt = 0;

function validationError(result: { error: string }): never {
  throw new Error(result.error);
}

// Every ticket operation requires the verified, passkey-backed Better Auth
// session. Reads and writes are scoped to the signed-in account; ticket ids
// from the client are never trusted without checking ownership.
export const getSupportTickets = GET(async () => {
  "use server";
  const account = await requireAccount();
  // Poll on read so opening /support picks up owner replies immediately even
  // if the minute cron missed a tick. The poll is a no-op without the
  // receiving key and skips already-stored email ids.
  const now = Date.now();
  if (now - lastPollAt >= POLL_INTERVAL_MS) {
    lastPollAt = now;
    try {
      await runSupportEmailPoll();
    } catch (error) {
      lastPollAt = 0;
      console.error("[support] on-demand poll failed", error);
    }
  }
  return listSupportTickets(account.id);
});

export async function createSupportTicket(input: {
  subject: string;
  message: string;
}): Promise<SupportMutationResult> {
  "use server";
  const account = await requireAccount();
  const parsed = parseSupportTicketInput(input);
  if (!parsed.ok) validationError(parsed);
  const { subject, message } = parsed.value;

  if ((await countSupportTickets(account.id)) >= MAX_TICKETS_PER_ACCOUNT) {
    throw new Error(
      "You have reached the ticket limit. Reply to an existing ticket instead.",
    );
  }

  const now = new Date();
  const id = crypto.randomUUID();
  const ref = supportTicketRef(id);
  const replyToken = supportReplyToken();
  await insertSupportTicket({
    id,
    ref,
    userId: account.id,
    replyToken,
    subject,
    body: message,
    messageId: crypto.randomUUID(),
    now,
  });

  const emailed = await sendSupportTicketEmail({
    to: supportInboxEmails(),
    replyToken,
    ticketId: id,
    ticketRef: ref,
    subject,
    authorName: account.name,
    authorEmail: account.email,
    message,
    kind: "ticket",
    idempotencyKey: `support-ticket/${id}/created`,
  });

  return {
    tickets: await listSupportTickets(account.id),
    ticketId: id,
    emailed,
  };
}

export async function replyToSupportTicket(input: {
  ticketId: string;
  message: string;
}): Promise<SupportMutationResult> {
  "use server";
  const account = await requireAccount();
  const parsed = parseSupportReplyInput(input);
  if (!parsed.ok) validationError(parsed);
  const { ticketId, message } = parsed.value;

  const ticket = await findSupportTicketForUser(ticketId, account.id);
  if (!ticket) {
    throw new Error("That ticket was not found.");
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentReplies = await countRecentSupportReplies(account.id, dayAgo);
  if (recentReplies >= MAX_REPLIES_PER_ACCOUNT_PER_DAY) {
    throw new Error(
      "You have reached the daily reply limit. Please wait a day before replying again.",
    );
  }

  const messageId = crypto.randomUUID();
  await insertSupportReply({ id: messageId, ticketId: ticket.id, body: message });

  const emailed = await sendSupportTicketEmail({
    to: supportInboxEmails(),
    replyToken: ticket.replyToken,
    ticketId: ticket.id,
    ticketRef: ticket.ref,
    subject: ticket.subject,
    authorName: account.name,
    authorEmail: account.email,
    message,
    kind: "reply",
    idempotencyKey: `support-ticket/${ticket.id}/reply/${messageId}`,
  });

  return {
    tickets: await listSupportTickets(account.id),
    ticketId: ticket.id,
    emailed,
  };
}
