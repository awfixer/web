import { describe, expect, test } from "vitest";

import { UNVERIFIED_ACCOUNT_TTL_MS, unverifiedCutoff } from "./maintenance";

describe("unverified account retention", () => {
  test("cuts off accounts created more than 24 hours ago", () => {
    const now = new Date("2026-12-22T12:00:00.000Z");
    expect(UNVERIFIED_ACCOUNT_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(unverifiedCutoff(now).toISOString()).toBe(
      "2026-12-21T12:00:00.000Z",
    );
  });
});
