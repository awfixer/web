import { describe, expect, it } from "vitest";

import { betterStackTagSnippet } from "./betterstack-tag";

describe("betterStackTagSnippet", () => {
  it("emits the loader with the token, environment, and release", () => {
    const snippet = betterStackTagSnippet({
      token: "tag-token",
      environment: "production",
      release: "acwrest-abc123",
    });

    expect(snippet).toContain("betterstack.net/b.js?t=");
    expect(snippet).toContain("'betterstack',\"tag-token\"");
    expect(snippet).toContain(
      `betterstack('init',{"environment":"production","release":"acwrest-abc123"})`,
    );
  });

  it("returns empty when no tag token is configured", () => {
    expect(
      betterStackTagSnippet({
        token: "",
        environment: "development",
        release: "dev",
      }),
    ).toBe("");
    expect(
      betterStackTagSnippet({
        environment: "development",
        release: "dev",
      }),
    ).toBe("");
  });

  it("escapes characters that could break out of the inline script", () => {
    const snippet = betterStackTagSnippet({
      token: "</script><script>alert(1)</script>",
      environment: "</script>",
      release: "r",
    });
    expect(snippet).not.toContain("</script>");
    expect(snippet).toContain("\\u003c/script>");
  });
});
