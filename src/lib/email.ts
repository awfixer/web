import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import { Resend } from "resend";
import { env } from "virtual:solid-env/server";

import { supportReplyAddress } from "../server/support-config";
import { supportTicketEmailSubject } from "./support-email";

const resend = new Resend(env.RESEND_API_KEY);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function emailShell(options: {
  title: string;
  heading: string;
  body: string;
  ctaLabel: string;
  url: string;
  note: string;
}): string {
  const title = escapeHtml(options.title);
  const heading = escapeHtml(options.heading);
  const body = escapeHtml(options.body);
  const ctaLabel = escapeHtml(options.ctaLabel);
  const url = escapeHtml(options.url);
  const note = escapeHtml(options.note);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body style="margin:0;padding:0;background:#000;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000;">
      <tr>
        <td align="center" style="padding:40px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;border:1px solid #ffffff33;border-radius:12px;background:#080808;">
            <tr>
              <td style="padding:34px 32px;">
                <p style="margin:0 0 28px;font-size:13px;letter-spacing:0.12em;color:#8a8a8a;">ACW</p>
                <h1 style="margin:0 0 16px;font-size:24px;line-height:1.15;font-weight:700;color:#fff;">${heading}</h1>
                <p style="margin:0 0 28px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.5;color:#c8c8c8;">${body}</p>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;">
                  <tr>
                    <td style="border-radius:8px;background:#fff;">
                      <a href="${url}" style="display:inline-block;padding:14px 22px;color:#000;font-size:14px;font-weight:700;text-decoration:none;letter-spacing:0.04em;">${ctaLabel}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 20px;font-size:12px;line-height:1.5;color:#8a8a8a;word-break:break-all;">Or paste this link into your browser:<br /><a href="${url}" style="color:#fff;">${url}</a></p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#8a8a8a;">${note}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function supportEmailShell(options: {
  kind: "ticket" | "reply";
  ticketRef: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  message: string;
  url: string;
}): string {
  const title = escapeHtml(supportTicketEmailSubject(options.ticketRef, options.subject));
  const label = escapeHtml(
    options.kind === "ticket" ? "New support ticket" : "New reply on a support ticket",
  );
  const ref = escapeHtml(options.ticketRef);
  const subject = escapeHtml(options.subject);
  const author = `${escapeHtml(options.authorName)} <${escapeHtml(options.authorEmail)}>`;
  const message = escapeHtml(options.message);
  const url = escapeHtml(options.url);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body style="margin:0;padding:0;background:#000;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000;">
      <tr>
        <td align="center" style="padding:40px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;border:1px solid #ffffff33;background:#000;">
            <tr>
              <td style="padding:30px 28px 22px;border-bottom:1px solid #ffffff33;">
                <p style="margin:0 0 18px;font-size:12px;letter-spacing:0.16em;color:#9c9c9c;">ACW / SUPPORT</p>
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#9c9c9c;">${label}</p>
                <h1 style="margin:0;font-size:30px;line-height:1;letter-spacing:-0.04em;font-weight:800;color:#fff;">${ref}</h1>
                <p style="margin:14px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:19px;line-height:1.35;color:#e5e5e5;">${subject}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px;border-bottom:1px solid #ffffff33;">
                <p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#9c9c9c;">FROM ${author}</p>
                <pre style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.55;color:#e5e5e5;">${message}</pre>
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;">
                  <tr>
                    <td style="background:#fff;">
                      <a href="${url}" style="display:inline-block;padding:13px 20px;color:#000;font-size:13px;font-weight:700;text-decoration:none;letter-spacing:0.08em;">OPEN TICKET</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0;font-size:12px;line-height:1.55;color:#9c9c9c;">Reply to this email to respond. Your reply appears on the ticket at ${url}.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

// Sends sit on live request paths (Better Auth callbacks, support actions) on
// a runtime where fetch has no default timeout; a stalled Resend call must not
// hang sign-up or support requests. A timeout counts as a failed send.
const SEND_TIMEOUT_MS = 10_000;

async function sendEmail(options: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  replyTo?: string;
}): Promise<boolean> {
  try {
    const { error } = await resend.emails.send(
      {
        from: env.EMAIL_FROM,
        to: [options.to],
        subject: options.subject,
        html: options.html,
        text: options.text,
        ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      },
      {
        idempotencyKey: options.idempotencyKey,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );

    if (error) {
      Sentry.captureException(error, {
        tags: { area: "email", operation: "resend.send" },
        extra: { idempotencyKey: options.idempotencyKey },
      });
      console.error("[email] Resend send failed", {
        idempotencyKey: options.idempotencyKey,
        message: error.message,
      });
      return false;
    }
    return true;
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "email", operation: "resend.send" },
      extra: { idempotencyKey: options.idempotencyKey },
    });
    console.error("[email] Resend send threw", {
      idempotencyKey: options.idempotencyKey,
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export async function sendVerificationEmail(options: {
  to: string;
  name: string;
  url: string;
  idempotencyKey: string;
  purpose?: "signup" | "email-change";
}) {
  const name = options.name.trim() || "there";
  const isEmailChange = options.purpose === "email-change";
  const body = isEmailChange
    ? `Hi ${name}, confirm this new email address for your acw account.`
    : `Hi ${name}, your acw account was created. Confirm this address to verify your email and set up the passkey required to finish signing in.`;
  await sendEmail({
    to: options.to,
    subject: isEmailChange
      ? "Confirm your new acw email"
      : "Confirm your acw account",
    idempotencyKey: options.idempotencyKey,
    html: emailShell({
      title: isEmailChange
        ? "Confirm your new acw email"
        : "Confirm your acw account",
      heading: isEmailChange ? "Confirm your new email" : "Confirm your email",
      body,
      ctaLabel: "VERIFY EMAIL",
      url: options.url,
      note: isEmailChange
        ? "If you did not request this email change, you can ignore this email."
        : "If you did not create an acw account, you can ignore this email.",
    }),
    text: `${body}\n\n${options.url}\n\n${
      isEmailChange
        ? "If you did not request this email change, you can ignore this email."
        : "If you did not create an acw account, you can ignore this email."
    }`,
  });
}

export async function sendExistingUserSignUpEmail(options: {
  to: string;
  name: string;
  idempotencyKey: string;
}) {
  const name = options.name.trim() || "there";
  const loginUrl = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/login`;
  await sendEmail({
    to: options.to,
    subject: "Sign-up attempt for your acw account",
    idempotencyKey: options.idempotencyKey,
    html: emailShell({
      title: "Sign-up attempt for your acw account",
      heading: "Someone tried to sign up",
      body: `Hi ${name}, someone tried to create an acw account with this email. You already have an account — sign in instead, or reset your password.`,
      ctaLabel: "SIGN IN",
      url: loginUrl,
      note: "If this wasn't you, you can safely ignore this email.",
    }),
    text: `Hi ${name},\n\nSomeone tried to create an acw account with this email. You already have an account. Sign in here:\n${loginUrl}\n\nIf this wasn't you, you can safely ignore this email.`,
  });
}

export async function sendPasswordResetEmail(options: {
  to: string;
  name: string;
  url: string;
  idempotencyKey: string;
}) {
  const name = options.name.trim() || "there";
  await sendEmail({
    to: options.to,
    subject: "Reset your acw password",
    idempotencyKey: options.idempotencyKey,
    html: emailShell({
      title: "Reset your acw password",
      heading: "Reset your password",
      body: `Hi ${name}, use the link below to choose a new password for your acw account. This link expires soon.`,
      ctaLabel: "RESET PASSWORD",
      url: options.url,
      note: "If you did not request a password reset, you can ignore this email.",
    }),
    text: `Hi ${name},\n\nReset your acw password:\n${options.url}\n\nIf you did not request a password reset, you can ignore this email.`,
  });
}

export async function sendMfaRequiredEmail(options: {
  to: string;
  name: string;
  url: string;
  idempotencyKey: string;
}): Promise<boolean> {
  const name = options.name.trim() || "there";
  const body = `Hi ${name}, acw now requires a passkey (multi-factor authentication) on every account. Add a passkey with Face ID, Touch ID, Windows Hello, a physical security key, or your password manager to finish setting up and keep using your account.`;
  return sendEmail({
    to: options.to,
    subject: "Add a passkey to your acw account",
    idempotencyKey: options.idempotencyKey,
    html: emailShell({
      title: "Add a passkey to your acw account",
      heading: "Add a passkey",
      body,
      ctaLabel: "SET UP PASSKEY",
      url: options.url,
      note: "If you were not expecting this email, you can ignore it.",
    }),
    text: `${body}\n\n${options.url}\n\nIf you were not expecting this email, you can ignore it.`,
  });
}

/**
 * Notify the site owner about a new ticket or a new reply on an existing one.
 * Reply-To carries the ticket's unguessable token so replying in a mail client
 * routes the response back to the ticket without requiring a dashboard.
 */
export async function sendSupportTicketEmail(options: {
  to: string[];
  replyToken: string;
  ticketId: string;
  ticketRef: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  message: string;
  kind: "ticket" | "reply";
  idempotencyKey: string;
}): Promise<boolean> {
  const url = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/support#ticket-${options.ticketId}`;
  const subject = supportTicketEmailSubject(
    options.ticketRef,
    options.subject,
    options.kind === "reply",
  );
  const label = options.kind === "ticket" ? "New support ticket" : "New reply on a support ticket";
  const author = `${options.authorName} <${options.authorEmail}>`;
  const text = [
    label,
    `Ticket: ${options.ticketRef}`,
    `From: ${author}`,
    `Subject: ${options.subject}`,
    "",
    options.message,
    "",
    `Open the ticket: ${url}`,
    "Reply to this email to respond. Your reply appears on the ticket.",
  ].join("\n");

  const results = await Promise.all(
    options.to.map((to) =>
      sendEmail({
        to,
        subject,
        replyTo: supportReplyAddress(options.replyToken),
        idempotencyKey: `${options.idempotencyKey}/${to}`,
        html: supportEmailShell({
          kind: options.kind,
          ticketRef: options.ticketRef,
          subject: options.subject,
          authorName: options.authorName,
          authorEmail: options.authorEmail,
          message: options.message,
          url,
        }),
        text,
      }),
    ),
  );
  return results.length > 0 && results.every(Boolean);
}
