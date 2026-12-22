import { describe, expect, test } from "vitest";

import { formatNoiseDate, sanityImageUrl } from "./noise";

describe("noise helpers", () => {
  test("builds sized Sanity image URLs and leaves other URLs intact", () => {
    expect(sanityImageUrl("https://cdn.sanity.io/images/a/b.jpg", 800)).toBe(
      "https://cdn.sanity.io/images/a/b.jpg?auto=format&fit=max&w=800&q=80",
    );
    expect(sanityImageUrl("not a url", 800)).toBe("not a url");
    expect(sanityImageUrl(null, 800)).toBeNull();
  });

  test("formats valid dates and ignores empty/invalid values", () => {
    expect(formatNoiseDate("2026-12-21T12:00:00Z")).toMatch(
      /^[A-Z]{3} \d{2}, \d{4}$/,
    );
    expect(formatNoiseDate("")).toBe("");
    expect(formatNoiseDate("not a date")).toBe("");
  });
});
