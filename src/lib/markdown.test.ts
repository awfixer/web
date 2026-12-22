import { describe, expect, test } from "vitest";

import { parseMarkdown } from "./markdown";

describe("parseMarkdown", () => {
  test("parses headings and joins paragraph lines", () => {
    const blocks = parseMarkdown(
      "# Title\n\nfirst line\nsecond line\n\n## Section\n\nbody\r\n\r\n### Sub",
    );
    expect(blocks).toEqual([
      { type: "heading", level: 1, text: "Title" },
      { type: "paragraph", text: "first line second line" },
      { type: "heading", level: 2, text: "Section" },
      { type: "paragraph", text: "body" },
      { type: "heading", level: 3, text: "Sub" },
    ]);
  });
});
