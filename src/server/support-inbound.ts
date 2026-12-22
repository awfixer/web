import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import { Resend, type GetReceivingEmailResponseSuccess } from "resend";
import { env } from "virtual:solid-env/server";

import {
  extractSupportReplyBody,
  isAutoReplyHeaders,
  parseAddress,
  ticketRefFromSubject,
  ticketTokenFromRecipients,
} from "../lib/support-email";
import {
  existingSupportEmailIds,
  findSupportTicketByRef,
  findSupportTicketByToken,
  insertSupportEmailReply,
} from "../lib/support-db";
import { isSupportInboxSender, supportReplyDomain } from "./support-config";

const receivingResend = env.RESEND_RECEIVING_API_KEY
  ? new Resend(env.RESEND_RECEIVING_API_KEY)
  : null;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

interface IngestResult {
  stored: boolean;
  reason?: "sender" | "auto-reply" | "unknown-ticket" | "empty" | "duplicate";
}

/**
 * Turn one fetched Resend received email into a ticket response. Only mail
 * from the configured owner inbox(es) is accepted; everyone else is ignored
 * even if they somehow learn a Reply-To address.
 */
export async function ingestSupportInboundEmail(
  email: GetReceivingEmailResponseSuccess,
  emailId = email.id,
): Promise<IngestResult> {
  const sender = parseAddress(email.from);
  if (!sender || !isSupportInboxSender(sender.email)) {
    return { stored: false, reason: "sender" };
  }
  if (isAutoReplyHeaders(email.headers)) {
    return { stored: false, reason: "auto-reply" };
  }

  const recipients = [
    ...(email.to ?? []),
    ...(email.cc ?? []),
    ...(email.bcc ?? []),
  ];
  const token = ticketTokenFromRecipients(recipients, supportReplyDomain());
  let ticket = token ? await findSupportTicketByToken(token) : null;
  if (!ticket) {
    const ref = ticketRefFromSubject(email.subject ?? "");
    ticket = ref ? await findSupportTicketByRef(ref) : null;
  }
  if (!ticket) {
    return { stored: false, reason: "unknown-ticket" };
  }

  const body = extractSupportReplyBody({ text: email.text, html: email.html });
  if (!body) {
    return { stored: false, reason: "empty" };
  }

  const created = new Date(email.created_at);
  const createdAt = Number.isNaN(created.getTime()) ? new Date() : created;
  const stored = await insertSupportEmailReply({
    id: crypto.randomUUID(),
    ticketId: ticket.id,
    body,
    emailMessageId: emailId,
    createdAt,
  });
  return stored ? { stored } : { stored, reason: "duplicate" };
}

export async function handleResendWebhook(
  request: Request,
): Promise<Response> {
  const webhookSecret = env.RESEND_WEBHOOK_SECRET;
  if (!webhookSecret || !receivingResend) {
    return json(503, { error: "Support email webhook is not configured." });
  }

  const payload = await request.text();
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signature = request.headers.get("svix-signature");
  if (!id || !timestamp || !signature) {
    return json(400, { error: "Missing webhook signature headers." });
  }

  let event;
  try {
    event = receivingResend.webhooks.verify({
      payload,
      headers: { id, timestamp, signature },
      webhookSecret,
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "support", operation: "webhookVerify" },
    });
    return json(401, { error: "Invalid webhook signature." });
  }

  if (event.type !== "email.received") {
    return json(200, { ok: true, ignored: true });
  }

  try {
    const result = await receivingResend.emails.receiving.get(
      event.data.email_id,
    );
    if (result.error || !result.data) {
      const error =
        result.error ?? new Error("Received email was not found in Resend.");
      Sentry.captureException(error, {
        tags: { area: "support", operation: "inboundFetch" },
        extra: { emailId: event.data.email_id },
      });
      return json(502, { error: "Could not load the received email." });
    }
    const ingested = await ingestSupportInboundEmail(
      result.data,
      event.data.email_id,
    );
    return json(200, { ok: true, ...ingested });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "support", operation: "inboundIngest" },
      extra: { emailId: event.data.email_id },
    });
    console.error("[support] inbound email failed", error);
    return json(500, { error: "Could not process the received email." });
  }
}

export interface SupportPollResult {
  fetched: number;
  stored: number;
  skipped: number;
}

function isSupportReplyRecipient(recipient: string): boolean {
  const domain = supportReplyDomain();
  return ticketTokenFromRecipients([recipient], domain) !== null;
}

// One run fetches bodies for at most this many candidates; the rest stay for
// the next run (the minute cron catches up, and on-demand polls are bounded
// so a /support render never waits on a week of mail).
const POLL_FETCH_LIMIT = 10;
// Wall-clock budget for a single poll so callers (cron or /support read)
// always return promptly even if Resend is slow.
const POLL_BUDGET_MS = 12_000;

/**
 * Poll Resend's Receiving API for owner replies. The Resend plan's webhook
 * endpoint limit may be full, so the Worker's one-minute cron is the primary
 * path; a webhook can call handleResendWebhook later without changing storage.
 */
export async function runSupportEmailPoll(
  now = new Date(),
): Promise<SupportPollResult> {
  const result: SupportPollResult = { fetched: 0, stored: 0, skipped: 0 };
  if (!receivingResend) return result;

  const listed = await receivingResend.emails.receiving.list({
    limit: 100,
    startDate: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(),
  });
  if (listed.error || !listed.data) {
    Sentry.captureException(
      listed.error ?? new Error("Resend receiving list returned no data."),
      { tags: { area: "support", operation: "pollList" } },
    );
    return result;
  }

  const candidates = listed.data.data.filter((email) => {
    const sender = parseAddress(email.from);
    if (!sender || !isSupportInboxSender(sender.email)) return false;
    return (email.to ?? []).some(isSupportReplyRecipient);
  });
  const existing = await existingSupportEmailIds(
    candidates.map((email) => email.id),
  );
  const deadline = Date.now() + POLL_BUDGET_MS;
  let fetchedCount = 0;

  for (const candidate of candidates) {
    if (fetchedCount >= POLL_FETCH_LIMIT || Date.now() > deadline) break;
    if (existing.has(candidate.id)) {
      result.skipped += 1;
      continue;
    }
    // One bad candidate (network hiccup, DB error, malformed mail) must not
    // abort the rest of the batch or reject the whole poll; the next run
    // re-fetches anything not stored yet.
    try {
      const fetched = await receivingResend.emails.receiving.get(candidate.id);
      if (fetched.error || !fetched.data) {
        Sentry.captureException(
          fetched.error ??
            new Error("Resend receiving get returned no data."),
          {
            tags: { area: "support", operation: "pollGet" },
            extra: { emailId: candidate.id },
          },
        );
        continue;
      }
      result.fetched += 1;
      fetchedCount += 1;
      const ingested = await ingestSupportInboundEmail(
        fetched.data,
        candidate.id,
      );
      if (ingested.stored) result.stored += 1;
      else result.skipped += 1;
    } catch (error) {
      Sentry.captureException(error, {
        tags: { area: "support", operation: "pollCandidate" },
        extra: { emailId: candidate.id },
      });
    }
  }
  return result;
}
