import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import type { NoiseBlock } from "../lib/noise";
import { expectNoAxeViolations } from "../test/a11y";
import NoiseBlocks, { SponsoredLinksWidget } from "./NoiseBlocks";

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

  test("renders inline marks and external links with safe rel attributes", () => {
    const blocks: NoiseBlock[] = [
      {
        _type: "block",
        markDefs: [
          { _key: "link-1", _type: "link", href: "https://example.com" },
          {
            _key: "link-2",
            _type: "link",
            href: "https://same-tab.example",
            blank: false,
          },
        ],
        children: [
          { text: "bold", marks: ["strong"] },
          { text: " " },
          { text: "italic", marks: ["em"] },
          { text: " " },
          { text: "code", marks: ["code"] },
          { text: " " },
          { text: "external", marks: ["link-1"] },
          { text: " " },
          { text: "same tab", marks: ["link-2"] },
        ],
      },
    ];
    const { container, getByRole } = render(() => <NoiseBlocks blocks={blocks} />);

    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("em")?.textContent).toBe("italic");
    expect(container.querySelector("code")?.textContent).toBe("code");
    const external = getByRole("link", { name: "external" });
    expect(external).toHaveAttribute("href", "https://example.com");
    expect(external).toHaveAttribute("target", "_blank");
    expect(external).toHaveAttribute("rel", "noopener noreferrer");
    const sameTab = getByRole("link", { name: "same tab" });
    expect(sameTab).not.toHaveAttribute("target");
    expect(sameTab).not.toHaveAttribute("rel");
  });

  test("renders image figures with alt text, dimensions, lazy decoding, and captions", () => {
    const blocks: NoiseBlock[] = [
      {
        _type: "imageBlock",
        imageUrl: "https://cdn.sanity.io/images/a/b.jpg",
        imageWidth: 1200,
        imageHeight: 800,
        alt: "A quiet street",
        caption: "The street",
      },
      {
        _type: "imageBlock",
        imageUrl: "https://cdn.sanity.io/images/a/c.jpg",
      },
    ];
    const { container } = render(() => <NoiseBlocks blocks={blocks} />);
    const figures = container.querySelectorAll("figure.noise-figure");
    expect(figures).toHaveLength(2);

    const first = figures[0]!.querySelector("img")!;
    expect(first).toHaveAttribute("alt", "A quiet street");
    expect(first).toHaveAttribute("width", "1200");
    expect(first).toHaveAttribute("height", "800");
    expect(first).toHaveAttribute("loading", "lazy");
    expect(first).toHaveAttribute("decoding", "async");
    expect(figures[0]!.querySelector("figcaption")?.textContent).toBe("The street");

    const second = figures[1]!.querySelector("img")!;
    expect(second).toHaveAttribute("alt", "");
    expect(second).not.toHaveAttribute("width");
    expect(second).not.toHaveAttribute("height");
  });

  test("renders pull quotes and yells semantically", () => {
    const blocks: NoiseBlock[] = [
      {
        _type: "pullQuote",
        quote: "Keep it terse.",
        attribution: "acw",
      },
      { _type: "yell", text: "LOUDER" },
    ];
    const { container } = render(() => <NoiseBlocks blocks={blocks} />);

    const quote = container.querySelector("blockquote.noise-pullquote");
    expect(quote?.querySelector("p")?.textContent).toBe("Keep it terse.");
    expect(quote?.querySelector("cite")?.textContent).toBe("acw");
    expect(container.querySelector("p.noise-yell")?.textContent).toBe("LOUDER");
  });

  test("sponsored links omit inactive entries and mark paid links safely", () => {
    const { container, getByRole } = render(() => (
      <SponsoredLinksWidget
        title="Partners"
        disclosure="Paid placements"
        links={[
          {
            label: "Active",
            url: "https://example.com",
            note: "a note",
            logoUrl: "https://cdn.sanity.io/images/a/logo.png",
            active: true,
          },
          {
            label: "Inactive",
            url: "https://inactive.example",
            active: false,
          },
        ]}
      />
    ));

    expect(container.querySelector("aside.noise-widget")).not.toBeNull();
    expect(container.querySelector("h2")?.textContent).toBe("Partners");
    expect(container.textContent).toContain("Paid placements");
    expect(container.textContent).not.toContain("Inactive");

    const link = getByRole("link", { name: /active/i });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "sponsored noopener noreferrer");
    expect(link.querySelector("img")).toHaveAttribute("alt", "");
    expect(link.querySelector("img")).toHaveAttribute("loading", "lazy");
  });

  test("rich Noise content passes component-level axe checks", async () => {
    const blocks: NoiseBlock[] = [
      {
        _type: "block",
        style: "h2",
        children: [{ text: "A heading" }],
      },
      {
        _type: "block",
        listItem: "bullet",
        children: [{ text: "an item" }],
      },
      {
        _type: "block",
        children: [{ text: "Plain paragraph." }],
      },
      {
        _type: "imageBlock",
        imageUrl: "https://cdn.sanity.io/images/a/b.jpg",
        imageWidth: 1200,
        imageHeight: 800,
        alt: "A quiet street",
        caption: "The street",
      },
      {
        _type: "sponsoredLinks",
        title: "Partners",
        disclosure: "Paid placements",
        links: [{ label: "Active", url: "https://example.com" }],
      },
    ];
    const { container } = render(() => (
      <main>
        <h1>Noise fixture</h1>
        <NoiseBlocks blocks={blocks} />
      </main>
    ));

    await expectNoAxeViolations(container);
  });
});
