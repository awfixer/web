import { describe, expect, test } from "vitest";

import { SITE_DESCRIPTION } from "./meta";
import {
  OG_IMAGE,
  SITE_URL,
  buildHeadMetadata,
  canonicalUrl,
  resolveHead,
  resolveHeadMetadata,
} from "./head";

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

describe("canonicalUrl", () => {
  test("builds absolute URLs on the production origin and normalizes slashes", () => {
    expect(canonicalUrl("/")).toBe(`${SITE_URL}/`);
    expect(canonicalUrl("")).toBe(`${SITE_URL}/`);
    expect(canonicalUrl("/things/")).toBe(`${SITE_URL}/things`);
    expect(canonicalUrl("noise/a-post/")).toBe(`${SITE_URL}/noise/a-post`);
  });
});

describe("buildHeadMetadata", () => {
  test("expands a resolved head into description, canonical, Open Graph, and Twitter tags", () => {
    const metadata = buildHeadMetadata(
      { title: "Things - acw", description: "things made for the fun of it" },
      "/things/",
    );
    const canonical = `${SITE_URL}/things`;
    const image = `${SITE_URL}${OG_IMAGE.path}`;

    expect(metadata.title).toBe("Things - acw");
    expect(metadata.description).toBe("things made for the fun of it");
    expect(metadata.canonical).toBe(canonical);
    expect(metadata.links).toEqual([{ rel: "canonical", href: canonical }]);
    expect(metadata.meta).toContainEqual({
      name: "description",
      content: "things made for the fun of it",
    });
    expect(metadata.meta).toContainEqual({
      property: "og:title",
      content: "Things - acw",
    });
    expect(metadata.meta).toContainEqual({
      property: "og:description",
      content: "things made for the fun of it",
    });
    expect(metadata.meta).toContainEqual({
      property: "og:url",
      content: canonical,
    });
    expect(metadata.meta).toContainEqual({
      property: "og:image",
      content: image,
    });
    expect(metadata.meta).toContainEqual({
      property: "og:image:width",
      content: String(OG_IMAGE.width),
    });
    expect(metadata.meta).toContainEqual({
      property: "og:image:height",
      content: String(OG_IMAGE.height),
    });
    expect(metadata.meta).toContainEqual({
      property: "og:image:alt",
      content: OG_IMAGE.alt,
    });
    expect(metadata.meta).toContainEqual({
      name: "twitter:card",
      content: "summary_large_image",
    });
    expect(metadata.meta).toContainEqual({
      name: "twitter:image",
      content: image,
    });
    expect(metadata.meta).toContainEqual({
      name: "twitter:title",
      content: "Things - acw",
    });
  });

  test("falls back to the site description when a route has none", () => {
    const metadata = buildHeadMetadata({ title: "acw", description: "" }, "/");
    expect(metadata.description).toBe(SITE_DESCRIPTION);
    expect(metadata.meta).toContainEqual({
      name: "description",
      content: SITE_DESCRIPTION,
    });
    expect(metadata.meta).toContainEqual({
      property: "og:description",
      content: SITE_DESCRIPTION,
    });
  });
});

describe("resolveHeadMetadata", () => {
  test("resolves the matched route head and builds metadata for its pathname", () => {
    const metadata = resolveHeadMetadata(
      [
        [{ title: "acw" }, { name: "description", content: "root" }],
        [{ title: "Who is ACW - acw" }, { name: "description", content: "about austin" }],
      ],
      "/who",
    );
    expect(metadata.title).toBe("Who is ACW - acw");
    expect(metadata.canonical).toBe(`${SITE_URL}/who`);
    expect(metadata.meta).toContainEqual({
      property: "og:url",
      content: `${SITE_URL}/who`,
    });
  });
});
