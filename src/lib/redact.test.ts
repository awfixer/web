import { describe, expect, it } from "vitest";

import { redactSensitive } from "./redact";

describe("redactSensitive", () => {
  it("redacts credential-like keys recursively and keeps safe values", () => {
    const event = {
      message: "failed",
      extra: {
        token: "secret",
        nested: { cookie: "session", safe: "kept" },
        list: [{ password: "hunter2", role: "Knight" }],
      },
      user: { id: "42", email: "a@b.c" },
    };

    expect(redactSensitive(event)).toEqual({
      message: "failed",
      extra: {
        token: "[Filtered]",
        nested: { cookie: "[Filtered]", safe: "kept" },
        list: [{ password: "[Filtered]", role: "Knight" }],
      },
      user: { id: "42", email: "a@b.c" },
    });
  });

  it("handles circular references", () => {
    const value: Record<string, unknown> = { ok: true };
    value.self = value;
    expect(redactSensitive(value)).toEqual({ ok: true, self: "[Circular]" });
  });
});
