import { describe, expect, test } from "vitest";

import {
  buildShopItemsSection,
  buildSiteIndex,
  renderLlmsTxt,
  siteSummary,
} from "./site-index";

describe("site index", () => {
  test("renders llms.txt with absolute links and every section", () => {
    const text = renderLlmsTxt("https://acw.rest");

    expect(text.startsWith("# acw\n\n> ")).toBe(true);
    expect(text).toContain(`> ${siteSummary}`);
    expect(text).toContain("## Pages");
    expect(text).toContain("## Pod episodes");
    expect(text).toContain(
      "- [Home](https://acw.rest/): the front door: acw, and a link to @awfixer on x.",
    );
    expect(text).toContain(
      "- [Pod](https://acw.rest/pod): [the podcast]: a show about the fine print, the paperwork that takes rights away, and the people who walked away clean.",
    );
    expect(text).toContain(
      "- [00 / The trailer](https://acw.rest/pod/trailer): Two minutes and eight seconds. The argument in one go. (not out yet)",
    );
    expect(text).toContain(
      "- [01 / Nobody read the clause. Everybody agreed to it.](https://acw.rest/pod/nobody-read-the-clause): A rental agreement that gave away rather more than the deposit. (not out yet)",
    );
    expect(text).toContain(
      "- [4chan](https://acw.rest/places/4chan): 4chan is the origin of all internet culture. (website)",
    );
    expect(text).toContain(
      "- [Legal](https://acw.rest/legal): privacy, terms, and other legal documents, managed in sanity. individual pages live at /legal/<slug>.",
    );
    expect(text).toContain(
      "- [Support](https://acw.rest/support): open a support ticket and follow the email-backed reply thread; redirects to sign in when signed out.",
    );
    expect(text).toContain(
      "- [Index](https://acw.rest/index): a human-readable rendering of llms.txt.",
    );
    expect(text).toContain(
      "- [llms.txt](https://acw.rest/llms.txt): the generated markdown index of every page.",
    );
    expect(text.endsWith("\n")).toBe(true);
  });

  test("includes live shop product pages and test item tags", () => {
    const index = buildSiteIndex([
      {
        id: "prod_1",
        title: "Test Tee",
        description: "A test product.",
        handle: "test-tee",
        thumbnail: null,
        images: [],
        isTestItem: true,
        subscriptionTier: null,
        variants: [],
      },
    ]);
    const text = renderLlmsTxt("https://acw.rest", index);

    expect(text).toContain("## Curated Consumerism items");
    expect(text).toContain(
      "- [Curated Consumerism](https://acw.rest/things): curated consumerism from the acw workshop, fulfilled by medusa. product pages live at /things/item/<handle>; sign in to add items to a cart.",
    );
    expect(text).toContain(
      "- [ACW's doohickeys](https://acw.rest/doohickeys): doohickeys built by acw for the love of the game — acwm, a window manager.",
    );
    expect(text).toContain(
      "- [Test Tee](https://acw.rest/things/item/test-tee): A test product. (Test item)",
    );
  });

  test("omits the shop section when there are no products", () => {
    expect(buildShopItemsSection([])).toBeUndefined();
    const text = renderLlmsTxt("https://acw.rest", buildSiteIndex([]));
    expect(text).not.toContain("## Curated Consumerism items");
  });

  test("collapses whitespace and truncates long product descriptions", () => {
    const section = buildShopItemsSection([
      {
        id: "prod_2",
        title: "Tee",
        description: `  ${"A".repeat(200)}  \n\n  more  `,
        handle: "tee",
        thumbnail: null,
        images: [],
        isTestItem: false,
        subscriptionTier: null,
        variants: [],
      },
      {
        id: "prod_3",
        title: "Empty",
        description: null,
        handle: "empty",
        thumbnail: null,
        images: [],
        isTestItem: false,
        subscriptionTier: null,
        variants: [],
      },
    ]);
    const entries = section?.entries ?? [];

    expect(entries[0]?.description.length).toBeLessThanOrEqual(180);
    expect(entries[0]?.description).toMatch(/^A+…$/);
    expect(entries[0]?.tag).toBeUndefined();
    expect(entries[1]?.description).toBe("a shop item from the acw workshop.");
  });

  test("escapes markdown text and URL parentheses in generated output", () => {
    const text = renderLlmsTxt("https://acw.rest/", {
      title: "a [b]",
      summary: "sum\nmary",
      note: "",
      sections: [
        {
          id: "x",
          title: "Sec[tion]",
          entries: [
            {
              title: "Link [one]",
              href: "/places/a(b) c",
              description: "desc  here",
            },
          ],
        },
      ],
    });

    expect(text).toContain("# a \\[b\\]");
    expect(text).toContain("> sum mary");
    expect(text).toContain(
      "- [Link \\[one\\]](https://acw.rest/places/a%28b%29%20c): desc here",
    );
  });
});
