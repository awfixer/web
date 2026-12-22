import { describe, expect, test } from "vitest";

import {
  buildSupportReplyAddress,
  extractSupportReplyBody,
  htmlToText,
  isAutoReplyHeaders,
  parseAddress,
  parseSupportReplyInput,
  parseSupportTicketInput,
  supportReplyToken,
  supportTicketEmailSubject,
  supportTicketRef,
  ticketRefFromSubject,
  ticketTokenFromRecipients,
  trimQuotedReply,
} from "./support-email";

describe("support ticket helpers", () => {
  test("normalizes and validates ticket input", () => {
    expect(
      parseSupportTicketInput({
        subject: "  Can't   sign in  ",
        message: "  First line\r\nSecond line  ",
      }),
    ).toEqual({
      ok: true,
      value: {
        subject: "Can't sign in",
        message: "First line\nSecond line",
      },
    });
    expect(parseSupportTicketInput({ subject: "hi", message: "body" })).toEqual({
      ok: false,
      error: "Add a subject (3 characters minimum).",
    });
    expect(parseSupportTicketInput({ subject: "Valid", message: "  " })).toEqual({
      ok: false,
      error: "Write a message for the ticket.",
    });
    expect(
      parseSupportTicketInput({ subject: "x".repeat(161), message: "body" }),
    ).toEqual({
      ok: false,
      error: "Keep the subject under 160 characters.",
    });
  });

  test("normalizes and validates reply input", () => {
    expect(
      parseSupportReplyInput({ ticketId: " ticket_1 ", message: " More info " }),
    ).toEqual({
      ok: true,
      value: { ticketId: "ticket_1", message: "More info" },
    });
    expect(parseSupportReplyInput({ ticketId: "", message: "x" })).toEqual({
      ok: false,
      error: "That ticket was not found.",
    });
    expect(parseSupportReplyInput({ ticketId: "t", message: "" })).toEqual({
      ok: false,
      error: "Write a reply before sending.",
    });
  });

  test("builds stable refs, reply addresses, and subjects", () => {
    expect(supportTicketRef("a1b2c3d4-e5f6-4789-abcd-ef0123456789")).toBe(
      "ACW-A1B2C3D4",
    );
    expect(buildSupportReplyAddress("ABC123", "@ringole.resend.app")).toBe(
      "ticket+abc123@ringole.resend.app",
    );
    expect(supportTicketEmailSubject("ACW-A1B2C3D4", "Can't sign in")).toBe(
      "[Support #ACW-A1B2C3D4] Can't sign in",
    );
    expect(
      supportTicketEmailSubject("ACW-A1B2C3D4", "Can't sign in", true),
    ).toBe("Re: [Support #ACW-A1B2C3D4] Can't sign in");
    const token = supportReplyToken();
    expect(token).toMatch(/^[a-f0-9]{24}$/);
    expect(supportReplyToken()).not.toBe(token);
  });

  test("parses addresses and extracts the ticket token or ref", () => {
    expect(parseAddress('"Austin" <A@ACW.REST>')).toEqual({
      email: "a@acw.rest",
      name: "Austin",
    });
    expect(parseAddress("a@acw.rest")).toEqual({
      email: "a@acw.rest",
      name: null,
    });
    expect(parseAddress("not-an-address")).toBeNull();

    expect(
      ticketTokenFromRecipients(
        ["a@acw.rest", "ACW <ticket+AbC123@Ringole.Resend.App>"],
        "ringole.resend.app",
      ),
    ).toBe("abc123");
    expect(
      ticketTokenFromRecipients(["ticket+abc123@evil.example"], "ringole.resend.app"),
    ).toBeNull();
    expect(ticketTokenFromRecipients(["ticket+@ringole.resend.app"], "ringole.resend.app")).toBeNull();

    expect(
      ticketRefFromSubject("Re: [Support #ACW-A1B2C3D4] Can't sign in"),
    ).toBe("ACW-A1B2C3D4");
    expect(ticketRefFromSubject("No ticket here")).toBeNull();
  });

  test("detects auto-replies and bulk headers case-insensitively", () => {
    expect(isAutoReplyHeaders({ "Auto-Submitted": "auto-replied" })).toBe(true);
    expect(isAutoReplyHeaders({ "auto-submitted": "no" })).toBe(false);
    expect(isAutoReplyHeaders({ Precedence: "bulk" })).toBe(true);
    expect(isAutoReplyHeaders({ "X-Autoreply": "yes" })).toBe(true);
    expect(isAutoReplyHeaders({})).toBe(false);
    expect(isAutoReplyHeaders(null)).toBe(false);
  });

  test("turns email HTML into readable plain text", () => {
    expect(
      htmlToText(
        "<style>.x{color:red}</style><p>Hello&nbsp;<strong>there</strong></p><p>Line 2<br>Line 3</p>",
      ),
    ).toBe("Hello there\nLine 2\nLine 3");
    expect(htmlToText("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
      "<script>alert(1)</script>",
    );
  });

  test("trims quoted history without cutting the new reply", () => {
    const gmail = [
      "Thanks, that worked.",
      "",
      "On Sun, Dec 22, 2026 at 10:00 AM acw <noreply@acw.rest> wrote:",
      "> Original message",
    ].join("\n");
    expect(trimQuotedReply(gmail)).toBe("Thanks, that worked.");

    const outlook = [
      "See the attached detail.",
      "",
      "-----Original Message-----",
      "From: acw <noreply@acw.rest>",
      "Sent: Sunday, December 22, 2026",
    ].join("\n");
    expect(trimQuotedReply(outlook)).toBe("See the attached detail.");

    const plain = "Just a plain reply.\n\nWith two paragraphs.";
    expect(trimQuotedReply(plain)).toBe(plain);
  });

  test("prefers plain text, falls back to HTML, and never returns markup", () => {
    expect(
      extractSupportReplyBody({
        text: "Plain reply\n\nOn Sun, Dec 22, 2026 at 10:00 AM acw wrote:\n> old",
        html: "<p>Ignored HTML</p>",
      }),
    ).toBe("Plain reply");
    expect(
      extractSupportReplyBody({
        text: null,
        html: "<p>HTML <b>reply</b></p><p>Second line</p>",
      }),
    ).toBe("HTML reply\nSecond line");
    expect(extractSupportReplyBody({ text: "", html: "" })).toBe("");
  });
});
