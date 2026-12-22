import { describe, expect, test } from "vitest";

import { pageHead } from "./meta";

describe("pageHead", () => {
  test("returns a title and a non-empty description", () => {
    const head = pageHead("Things - acw", "things made for the love of the game");
    expect(head.meta).toEqual([
      { title: "Things - acw" },
      { name: "description", content: "things made for the love of the game" },
    ]);
  });
});
