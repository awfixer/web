import { describe, expect, test } from "vitest";

import { resolveHead } from "./head";

describe("resolveHead", () => {
  test("falls back to the site defaults when no route sets head metadata", () => {
    expect(resolveHead([])).toEqual({ title: "acw", description: "" });
    expect(resolveHead([undefined, []])).toEqual({
      title: "acw",
      description: "",
    });
  });

  test("uses the deepest route's title and description (last match wins)", () => {
    expect(
      resolveHead([
        [
          { title: "acw" },
          { name: "description", content: "root description" },
        ],
        [
          { title: "Things - acw" },
          { name: "description", content: "things made for the fun of it" },
        ],
      ]),
    ).toEqual({
      title: "Things - acw",
      description: "things made for the fun of it",
    });
  });

  test("uses the last title and description within one route's meta list", () => {
    expect(
      resolveHead([
        [
          { title: "First" },
          { title: "Second" },
          { name: "description", content: "first description" },
          { name: "description", content: "second description" },
        ],
      ]),
    ).toEqual({ title: "Second", description: "second description" });
  });

  test("ignores empty titles, non-description meta, and non-string content", () => {
    expect(
      resolveHead([
        [{ title: "" }, { name: "keywords", content: "not a description" }],
        [{ title: "Leaf" }, { name: "description", content: 42 }],
      ]),
    ).toEqual({ title: "Leaf", description: "" });
  });
});
