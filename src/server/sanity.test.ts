import { afterEach, describe, expect, test, vi } from "vitest";

import { sanityQuery } from "./sanity";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sanityQuery", () => {
  test("requests the published dataset with JSON-encoded params and returns the result", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ result: { title: "Hello" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await sanityQuery("query text", { slug: "a/b", n: 2 });

    expect(result).toEqual({ title: "Hello" });
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname).toBe("/v2026-12-21/data/query/production");
    expect(url.searchParams.get("query")).toBe("query text");
    expect(url.searchParams.get("perspective")).toBe("published");
    expect(url.searchParams.get("$slug")).toBe('"a/b"');
    expect(url.searchParams.get("$n")).toBe("2");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toEqual({ Accept: "application/json" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  test("returns null when the response has no result", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ result: null }), { status: 200 })),
    );
    await expect(sanityQuery("query")).resolves.toBeNull();
  });

  test("fails loudly on HTTP errors and GROQ error payloads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 503 })),
    );
    await expect(sanityQuery("query")).rejects.toThrow("HTTP 503");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: "bad query" } }), {
          status: 200,
        }),
      ),
    );
    await expect(sanityQuery("query")).rejects.toThrow("bad query");
  });
});
