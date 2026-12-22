import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sanityQuery: vi.fn(),
  readAccount: vi.fn(),
}));

vi.mock("./sanity", () => ({
  CONTENT_BODY_PROJECTION: "",
  sanityQuery: mocks.sanityQuery,
}));

vi.mock("./account", () => ({
  readAccount: mocks.readAccount,
}));

const { loadNoiseHome, loadNoisePost } = await import("./noise");

const baseSettings = {
  title: "Noise",
  tagline: "yelling at the interwebs",
  loginGating: false,
  loginGateMessage: "Sign in first.",
  sponsoredHeading: "Sponsored links",
  sponsoredDisclosure: "Paid placements",
  sponsoredLinks: [],
};

function routeSanity({
  settings = baseSettings,
  posts = [],
  post = null,
  failPosts = false,
  failPost = false,
}: {
  settings?: typeof baseSettings | null;
  posts?: Array<Record<string, unknown>>;
  post?: Record<string, unknown> | null;
  failPosts?: boolean;
  failPost?: boolean;
}) {
  mocks.sanityQuery.mockImplementation(async (query: string) => {
    if (query.includes('_type == "noiseSettings"')) return settings;
    if (query.includes("slug.current == $slug")) {
      if (failPost) throw new Error("sanity down");
      return post;
    }
    if (failPosts) throw new Error("sanity down");
    return posts;
  });
}

beforeEach(() => {
  mocks.sanityQuery.mockReset();
  mocks.readAccount.mockReset();
  mocks.readAccount.mockResolvedValue(null);
});

describe("loadNoiseHome", () => {
  test("gates the home feed when login gating is enabled and the reader is signed out", async () => {
    routeSanity({ settings: { ...baseSettings, loginGating: true } });

    await expect(loadNoiseHome()).resolves.toEqual({
      configured: true,
      gated: true,
      signedIn: false,
      settings: { ...baseSettings, loginGating: true },
      posts: [],
      loginGateMessage: "Sign in first.",
    });
    // The posts query is never sent to Sanity while gated.
    expect(mocks.sanityQuery).toHaveBeenCalledTimes(1);
  });

  test("returns the post list when gating is off or the reader is signed in", async () => {
    routeSanity({ posts: [{ _id: "p1", title: "Post", slug: "post" }] });

    await expect(loadNoiseHome()).resolves.toMatchObject({
      gated: false,
      posts: [{ _id: "p1", title: "Post", slug: "post" }],
    });

    mocks.readAccount.mockResolvedValue({ id: "user_1" });
    routeSanity({
      settings: { ...baseSettings, loginGating: true },
      posts: [{ _id: "p2", title: "Member post", slug: "member" }],
    });
    await expect(loadNoiseHome()).resolves.toMatchObject({
      gated: false,
      signedIn: true,
      posts: [{ _id: "p2", title: "Member post", slug: "member" }],
    });
  });

  test("contains a post query failure behind the fallback error message", async () => {
    routeSanity({ failPosts: true });

    await expect(loadNoiseHome()).resolves.toMatchObject({
      configured: true,
      gated: false,
      posts: [],
      error: "Noise could not be reached right now.",
    });
  });
});

describe("loadNoisePost", () => {
  test("treats a blank slug as not found without querying Sanity", async () => {
    routeSanity({});
    await expect(loadNoisePost("  ")).resolves.toMatchObject({
      post: null,
      notFound: true,
    });
    expect(mocks.sanityQuery).toHaveBeenCalledTimes(1);
  });

  test("gates members-only posts for signed-out readers", async () => {
    routeSanity({
      post: { _id: "p1", title: "Secret", slug: "secret", membersOnly: true },
    });

    await expect(loadNoisePost("secret")).resolves.toEqual({
      configured: true,
      gated: true,
      signedIn: false,
      settings: baseSettings,
      post: null,
      loginGateMessage:
        "This story is for account members. Sign in to keep reading.",
    });
  });

  test("returns members-only posts for signed-in readers and normalizes a missing body", async () => {
    mocks.readAccount.mockResolvedValue({ id: "user_1" });
    routeSanity({
      post: { _id: "p1", title: "Secret", slug: "secret", membersOnly: true },
    });

    await expect(loadNoisePost(" secret ")).resolves.toMatchObject({
      gated: false,
      signedIn: true,
      post: {
        _id: "p1",
        title: "Secret",
        slug: "secret",
        body: [],
      },
    });
    expect(mocks.sanityQuery.mock.calls[1]?.[1]).toEqual({ slug: "secret" });
  });

  test("contains a failed post query behind the fallback error message", async () => {
    routeSanity({ failPost: true });
    await expect(loadNoisePost("secret")).resolves.toMatchObject({
      post: null,
      error: "Noise could not be reached right now.",
    });
  });
});
