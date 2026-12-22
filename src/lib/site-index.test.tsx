import { describe, expect, test } from "vitest";

import { buildSiteIndex, renderLlmsTxt, siteSummary } from "./site-index";

describe("site index", () => {
  test("renders llms.txt with absolute links and every section", () => {
    const text = renderLlmsTxt("https://acw.rest");

    expect(text.startsWith("# acw\n\n> ")).toBe(true);
    expect(text).toContain(`> ${siteSummary}`);
    expect(text).toContain("## Pages");
    expect(text).toContain(
      "- [Home](https://acw.rest/): the front door: acw, and a link to @awfixer on x.",
    );
    expect(text).toContain(
      "- [4chan](https://acw.rest/places/4chan): 4chan is the origin of all internet culture. (website)",
    );
    expect(text).toContain(
      "- [Legal](https://acw.rest/legal): privacy, terms, and other legal documents, managed in sanity. individual pages live at /legal/<slug>.",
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
        variants: [],
      },
    ]);
    const text = renderLlmsTxt("https://acw.rest", index);

    expect(text).toContain("## Shop items");
    expect(text).toContain(
      "- [Test Tee](https://acw.rest/shop/item/test-tee): A test product. (Test item)",
    );
  });
});
