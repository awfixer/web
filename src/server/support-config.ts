import "server-only";

import { env } from "virtual:solid-env/server";

import { parseList } from "../lib/admin";
import { buildSupportReplyAddress } from "../lib/support-email";

/** Owner inbox(es) that receive new tickets and replies. */
export function supportInboxEmails(): string[] {
  const emails = parseList(env.SUPPORT_INBOX_EMAIL).map((email) =>
    email.toLowerCase(),
  );
  return emails.length > 0 ? emails : ["a@acw.rest"];
}

/** Managed Resend receiving domain used for ticket+<token> Reply-To addresses. */
export function supportReplyDomain(): string {
  return env.SUPPORT_REPLY_DOMAIN.trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

export function supportReplyAddress(token: string): string {
  return buildSupportReplyAddress(token, supportReplyDomain());
}

export function isSupportInboxSender(email: string): boolean {
  return supportInboxEmails().includes(email.trim().toLowerCase());
}
