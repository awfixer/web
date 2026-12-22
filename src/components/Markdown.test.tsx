import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import Markdown from "./Markdown";
import { expectNoAxeViolations } from "../test/a11y";

describe("<Markdown />", () => {
  test("renders heading levels and paragraphs semantically", () => {
    const { container } = render(() => (
      <Markdown
        blocks={[
          { type: "heading", level: 1, text: "Title" },
          { type: "heading", level: 2, text: "Section" },
          { type: "heading", level: 3, text: "Subsection" },
          { type: "paragraph", text: "Body copy." },
        ]}
      />
    ));
    expect(container.querySelector("h1")?.textContent).toBe("Title");
    expect(container.querySelector("h2")?.textContent).toBe("Section");
    expect(container.querySelector("h3")?.textContent).toBe("Subsection");
    expect(container.querySelector("p")?.textContent).toBe("Body copy.");
  });

  test("passes component-level axe checks", async () => {
    const { container } = render(() => (
      <main>
        <Markdown
          blocks={[
            { type: "heading", level: 1, text: "Title" },
            { type: "paragraph", text: "Body copy." },
          ]}
        />
      </main>
    ));
    await expectNoAxeViolations(container);
  });
});
