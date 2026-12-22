import { beforeEach, describe, expect, test, vi } from "vitest";

const sanityQuery = vi.fn();

vi.mock("./sanity", () => ({
  CONTENT_BODY_PROJECTION: "",
  sanityQuery,
}));

const { loadLegalIndex, loadLegalPage, loadMarketingPage } = await import(
  "./pages"
);

beforeEach(() => {
  sanityQuery.mockReset();
});

describe("Sanity page loaders", () => {
  test("loads the legal index and wraps failures with a message", async () => {
    sanityQuery.mockResolvedValueOnce([{ _id: "1", title: "Privacy", slug: "privacy" }]);
    await expect(loadLegalIndex()).resolves.toEqual({
      pages: [{ _id: "1", title: "Privacy", slug: "privacy" }],
    });

    sanityQuery.mockRejectedValueOnce(new Error("offline"));
    await expect(loadLegalIndex()).resolves.toEqual({
      pages: [],
      error: "Legal pages could not be reached right now.",
    });
  });

  test("rejects blank slugs before querying and treats missing documents as not found", async () => {
    await expect(loadLegalPage("   ")).resolves.toEqual({
      page: null,
      notFound: true,
    });
    await expect(loadMarketingPage("")).resolves.toEqual({
      page: null,
      notFound: true,
    });
    expect(sanityQuery).not.toHaveBeenCalled();

    sanityQuery.mockResolvedValueOnce(null);
    await expect(loadLegalPage("privacy")).resolves.toEqual({
      page: null,
      notFound: true,
    });
  });

  test("trims slugs, normalizes missing bodies, and returns error states without throwing", async () => {
    sanityQuery.mockResolvedValueOnce({
      _id: "1",
      title: "Privacy",
      slug: "privacy",
    });
    await expect(loadLegalPage(" privacy ")).resolves.toEqual({
      page: {
        _id: "1",
        title: "Privacy",
        slug: "privacy",
        body: [],
      },
    });
    expect(sanityQuery.mock.calls[0]?.[1]).toEqual({ slug: "privacy" });

    sanityQuery.mockRejectedValueOnce(new Error("offline"));
    await expect(loadMarketingPage("launch")).resolves.toEqual({
      page: null,
      error: "That page could not be reached right now.",
    });
  });
});
