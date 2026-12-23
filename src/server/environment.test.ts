import { describe, expect, it } from "vitest";

import { betterStackEnvironmentName } from "./environment";

describe("betterStackEnvironmentName", () => {
  it("prefers the explicitly configured environment", () => {
    expect(betterStackEnvironmentName("staging", "http://localhost:3000")).toBe(
      "staging",
    );
  });

  it("reads a deployed https auth origin as production", () => {
    expect(betterStackEnvironmentName(undefined, "https://acw.rest")).toBe(
      "production",
    );
  });

  it("reads a local http origin as development", () => {
    expect(
      betterStackEnvironmentName(undefined, "http://localhost:3000"),
    ).toBe("development");
  });

  it("fails open to development when neither is set", () => {
    expect(betterStackEnvironmentName(undefined, undefined)).toBe(
      "development",
    );
  });
});
