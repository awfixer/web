// Pure support-ticket helpers shared by the web UI, outbound email, and the
// Resend inbound webhook. Nothing here touches env, the database, or the DOM.

export const SUPPORT_SUBJECT_MAX = 160;
export const SUPPORT_MESSAGE_MAX = 10_000;
export const SUPPORT_REPLY_BODY_MAX = 20_000;

export interface ParsedAddress {
  email: string;
  name: string | null;
}

export interface SupportTicketInput {
  subject: string;
  message: string;
}

export interface SupportReplyInput {
  ticketId: string;
  message: string;
}

export type SupportParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function stripControlCharacters(value: string, keepWhitespace: boolean): string {
  let out = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    const isWhitespace = code === 0x09 || code === 0x0a || code === 0x0d;
    if (code === 0x7f || (code < 0x20 && !(keepWhitespace && isWhitespace))) {
      continue;
    }
    out += char;
  }
  return out;
}

export function normalizeSupportSubject(value: unknown): string {
  if (typeof value !== "string") return "";
  return stripControlCharacters(value, true).replace(/\s+/g, " ").trim();
}

export function normalizeSupportMessage(value: unknown): string {
  if (typeof value !== "string") return "";
  return stripControlCharacters(value.replace(/\r\n?/g, "\n"), true).trim();
}

export function parseSupportTicketInput(
  input: unknown,
): SupportParseResult<SupportTicketInput> {
  const record =
    input && typeof input === "object"
      ? (input as Record<string, unknown>)
      : {};
  const subject = normalizeSupportSubject(record.subject);
  const message = normalizeSupportMessage(record.message);

  if (subject.length < 3) {
    return { ok: false, error: "Add a subject (3 characters minimum)." };
  }
  if (subject.length > SUPPORT_SUBJECT_MAX) {
    return {
      ok: false,
      error: `Keep the subject under ${SUPPORT_SUBJECT_MAX} characters.`,
    };
  }
  if (!message) {
    return { ok: false, error: "Write a message for the ticket." };
  }
  if (message.length > SUPPORT_MESSAGE_MAX) {
    return {
      ok: false,
      error: `Keep the message under ${SUPPORT_MESSAGE_MAX.toLocaleString("en-US")} characters.`,
    };
  }
  return { ok: true, value: { subject, message } };
}

export function parseSupportReplyInput(
  input: unknown,
): SupportParseResult<SupportReplyInput> {
  const record =
    input && typeof input === "object"
      ? (input as Record<string, unknown>)
      : {};
  const ticketId =
    typeof record.ticketId === "string" ? record.ticketId.trim() : "";
  const message = normalizeSupportMessage(record.message);

  if (!ticketId) {
    return { ok: false, error: "That ticket was not found." };
  }
  if (!message) {
    return { ok: false, error: "Write a reply before sending." };
  }
  if (message.length > SUPPORT_MESSAGE_MAX) {
    return {
      ok: false,
      error: `Keep the reply under ${SUPPORT_MESSAGE_MAX.toLocaleString("en-US")} characters.`,
    };
  }
  return { ok: true, value: { ticketId, message } };
}

export function supportTicketRef(id: string): string {
  const compact = id.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return `ACW-${compact.slice(0, 8)}`;
}

export function supportReplyToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function buildSupportReplyAddress(
  token: string,
  domain: string,
): string {
  // Defensive normalization: callers may pass a raw env value ("@domain").
  // supportReplyDomain() already normalizes; this keeps the lib function
  // correct on its own.
  const cleanDomain = domain.trim().replace(/^@+/, "").toLowerCase();
  return `ticket+${token.toLowerCase()}@${cleanDomain}`;
}

export function supportTicketEmailSubject(
  ref: string,
  subject: string,
  reply = false,
): string {
  return `${reply ? "Re: " : ""}[Support #${ref}] ${subject}`;
}

export function parseAddress(value: string | null | undefined): ParsedAddress | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const angle = trimmed.match(/^(.*)<([^<>]+)>$/);
  const rawEmail = angle ? angle[2]! : trimmed;
  const email = rawEmail.trim().replace(/^mailto:/i, "").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  let name: string | null = angle ? angle[1]!.trim() : null;
  if (name) {
    name = name.replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1").trim();
    if (!name) name = null;
  }
  return { email, name };
}

function lowerHeaders(
  headers: Record<string, string> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") out[key.toLowerCase()] = value;
  }
  return out;
}

export function isAutoReplyHeaders(
  headers: Record<string, string> | null | undefined,
): boolean {
  const normalized = lowerHeaders(headers);
  const autoSubmitted = normalized["auto-submitted"]?.trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return true;
  const precedence = normalized.precedence?.trim().toLowerCase();
  if (
    precedence &&
    ["bulk", "junk", "list", "auto_reply"].includes(precedence)
  ) {
    return true;
  }
  return Boolean(
    normalized["x-autoreply"] ||
      normalized["x-autorespond"] ||
      normalized["x-auto-response-suppress"] ||
      normalized["x-auto-reply"],
  );
}

export function ticketTokenFromRecipients(
  recipients: readonly string[] | null | undefined,
  domain: string,
): string | null {
  const cleanDomain = domain.trim().replace(/^@+/, "").toLowerCase();
  if (!cleanDomain) return null;
  for (const recipient of recipients ?? []) {
    const parsed = parseAddress(recipient);
    if (!parsed) continue;
    const suffix = `@${cleanDomain}`;
    if (!parsed.email.endsWith(suffix)) continue;
    const local = parsed.email.slice(0, -suffix.length);
    const match = local.match(/^ticket\+([a-z0-9]+)$/i);
    if (match) return match[1]!.toLowerCase();
  }
  return null;
}

export function ticketRefFromSubject(subject: string): string | null {
  const match = subject.match(/\b(ACW-[A-Z0-9]{6,12})\b/i);
  return match ? match[1]!.toUpperCase() : null;
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (entity, code: string) => {
      if (code.startsWith("#x") || code.startsWith("#X")) {
        const value = Number.parseInt(code.slice(2), 16);
        return Number.isFinite(value) && value > 0 && value <= 0x10ffff
          ? String.fromCodePoint(value)
          : entity;
      }
      if (code.startsWith("#")) {
        const value = Number.parseInt(code.slice(1), 10);
        return Number.isFinite(value) && value > 0 && value <= 0x10ffff
          ? String.fromCodePoint(value)
          : entity;
      }
      return named[code.toLowerCase()] ?? entity;
    },
  );
}

export function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, "");
  const withBreaks = withoutNoise
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withBreaks)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Drop the quoted history most mail clients append, without touching the new
 * reply above it. Conservative on purpose: only well-known attribution and
 * original-message separators are treated as cuts.
 */
export function trimQuotedReply(value: string): string {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  let cut = lines.length;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const trimmed = line.trim();

    if (/^On .+ wrote:\s*$/i.test(trimmed)) {
      cut = index;
      break;
    }
    if (/^-{2,}\s*Original Message\s*-{2,}\s*$/i.test(trimmed)) {
      cut = index;
      break;
    }
    if (/^_{5,}\s*$/.test(trimmed) && index > 0) {
      cut = index;
      break;
    }
    if (
      /^From:\s+/i.test(trimmed) &&
      lines
        .slice(index + 1, index + 5)
        .some((next) => /^(Sent|Date|To|Subject):\s+/i.test(next.trim()))
    ) {
      cut = index;
      break;
    }
  }

  const kept = lines.slice(0, cut);
  while (
    kept.length > 0 &&
    kept[kept.length - 1]!.trim().startsWith(">")
  ) {
    kept.pop();
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function extractSupportReplyBody(input: {
  text?: string | null;
  html?: string | null;
}): string {
  const text = input.text?.trim() ? trimQuotedReply(input.text) : "";
  if (text) return text.slice(0, SUPPORT_REPLY_BODY_MAX);
  const html = input.html?.trim()
    ? trimQuotedReply(htmlToText(input.html))
    : "";
  return html.slice(0, SUPPORT_REPLY_BODY_MAX);
}
