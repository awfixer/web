import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import type { NoiseBlock } from "../lib/noise";
import NoiseBlocks from "./NoiseBlocks";

describe("<NoiseBlocks />", () => {
  test("groups consecutive list blocks into semantic ordered/unordered lists", () => {
    const blocks: NoiseBlock[] = [
      {
        _type: "block",
        listItem: "bullet",
        children: [{ text: "one" }],
      },
      {
        _type: "block",
        listItem: "bullet",
        children: [{ text: "two" }],
      },
      {
        _type: "block",
        listItem: "number",
        children: [{ text: "first" }],
      },
      {
        _type: "block",
        children: [{ text: "paragraph" }],
      },
    ];
    const { container } = render(() => <NoiseBlocks blocks={blocks} />);
    const ul = container.querySelector("ul.noise-body-list-group");
    const ol = container.querySelector("ol.noise-body-list-group");
    expect(ul).not.toBeNull();
    expect(ol).not.toBeNull();
    expect(ul?.querySelectorAll("li")).toHaveLength(2);
    expect(ol?.querySelectorAll("li")).toHaveLength(1);
    expect(container.querySelector("p")?.textContent).toBe("paragraph");
  });
});
