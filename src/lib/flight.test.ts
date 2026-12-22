import { describe, expect, test, vi } from "vitest";
import { QueryClient, hashKey, type QueryKey } from "@tanstack/solid-query";
import { SINGLE_FLIGHT_HEADER } from "@solidjs/web/server-functions";

import {
  flightGateSkips,
  flightReporter,
  planFlightCollection,
  serverQueryFn,
  setFlightGate,
} from "./flight";

type CacheEntry = {
  state: { status: string };
  queryHash: string;
  queryKey: QueryKey;
  meta?: { flight?: { id: string; args: Array<unknown> } };
  getObserversCount: () => number;
};

function fakeQueryClient(entries: CacheEntry[]): QueryClient {
  return {
    getQueryCache: () => ({ getAll: () => entries }),
  } as unknown as QueryClient;
}

function requestWithFlightReport(body: unknown): Request {
  return new Request("https://acw.rest/_server", {
    method: "POST",
    headers: { "X-Query-Flight": JSON.stringify(body) },
  });
}

describe("serverQueryFn", () => {
  test("calls the server function with the captured args and records its recipe", async () => {
    const fn = Object.assign(async (id: string, limit: number) => `${id}:${limit}`, {
      id: "fn-users",
    });
    const options = serverQueryFn(fn, "abc", 5);

    await expect(options.queryFn()).resolves.toBe("abc:5");
    expect(options.meta.flight).toEqual({ id: "fn-users", args: ["abc", 5] });
  });
});

describe("flightReporter", () => {
  test("leaves non-flight requests untouched", () => {
    const queryClient = fakeQueryClient([]);
    const reporter = flightReporter(queryClient);
    const init: RequestInit = { method: "POST", headers: { "x-test": "1" } };

    expect(reporter(init)).toBe(init);
    const getInit: RequestInit = { method: "GET", headers: { accept: "*/*" } };
    expect(reporter(getInit)).toBe(getInit);
  });

  test("reports successful query hashes, active recipes, and preserves headers", () => {
    const entry = {
      state: { status: "success" },
      queryHash: hashKey(["users"]),
      queryKey: ["users","list"] as QueryKey,
      getObserversCount: () => 2,
      meta: { flight: { id: "fn-users", args: ["1"] } },
    } satisfies CacheEntry;
    const pending = {
      state: { status: "pending" },
      queryHash: hashKey(["pending"]),
      queryKey: ["pending"] as QueryKey,
      getObserversCount: () => 1,
    } satisfies CacheEntry;
    const inactiveRecipe = {
      state: { status: "pending" },
      queryHash: hashKey(["inactive"]),
      queryKey: ["inactive"] as QueryKey,
      getObserversCount: () => 0,
      meta: { flight: { id: "fn-inactive", args: [] } },
    } satisfies CacheEntry;

    const reporter = flightReporter(fakeQueryClient([entry, pending, inactiveRecipe]));
    const result = reporter({
      method: "POST",
      headers: new Headers({
        [SINGLE_FLIGHT_HEADER]: "sq",
        Authorization: "Bearer token",
      }),
    });

    const headers = new Headers(result.headers);
    expect(headers.get("authorization")).toBe("Bearer token");
    expect(JSON.parse(headers.get("X-Query-Flight")!)).toEqual({
      i: [hashKey(["users"])],
      r: [[["users", "list"], { id: "fn-users", args: ["1"] }]],
    });
  });

  test("escapes non-ASCII characters so the header stays latin1-safe", () => {
    const reporter = flightReporter(
      fakeQueryClient([
        {
          state: { status: "success" },
          queryHash: hashKey(["café"]),
          queryKey: ["café"] as QueryKey,
          getObserversCount: () => 0,
        },
      ]),
    );
    const result = reporter({
      method: "POST",
      headers: { [SINGLE_FLIGHT_HEADER]: "true" },
    });
    const raw = new Headers(result.headers).get("X-Query-Flight")!;

    expect(raw).toContain("caf\\u00e9");
    expect(JSON.parse(raw).i).toEqual([hashKey(["café"])]);
  });

  test("drops oversized reports instead of truncating them", () => {
    const entries: CacheEntry[] = Array.from({ length: 200 }, (_, index) => ({
      state: { status: "success" },
      queryHash: `hash-${index}-${"x".repeat(40)}`,
      queryKey: ["bulk", index] as QueryKey,
      getObserversCount: () => 0,
    }));
    const reporter = flightReporter(fakeQueryClient(entries));
    const init: RequestInit = {
      method: "POST",
      headers: { [SINGLE_FLIGHT_HEADER]: "true" },
    };

    expect(reporter(init)).toBe(init);
  });
});

describe("planFlightCollection", () => {
  test("keeps full collection when the mutation declares no keys", () => {
    const request = requestWithFlightReport({
      i: [hashKey(["users"])],
      r: [],
    });
    const plan = planFlightCollection(request, undefined);

    expect(plan.skip(["users"])).toBe(false);
    expect(plan.recipes).toEqual([]);
  });

  test("skips client-held hashes unless the mutation declares that key", () => {
    const request = requestWithFlightReport({
      i: [hashKey(["users"]), hashKey(["shop", "catalog"])],
      r: [],
    });
    const plan = planFlightCollection(request, ["users"]);

    expect(plan.skip(["users"])).toBe(false);
    expect(plan.skip(["shop", "catalog"])).toBe(true);
    expect(plan.skip(["noise", "home"])).toBe(false);
  });

  test("re-executes only declared, well-shaped recipes", () => {
    const request = requestWithFlightReport({
      i: [],
      r: [
        [["users", "1"], { id: "fn-user", args: ["1"] }],
        [["users", "2"], { id: "fn-user", args: ["2"] }],
        [["noise", "home"], { id: "fn-noise", args: [] }],
        [["users", "3"], { id: 42, args: [] }],
        ["not-a-pair"],
      ],
    });
    const plan = planFlightCollection(request, ["users"]);

    expect(plan.recipes).toEqual([
      [["users", "1"], { id: "fn-user", args: ["1"] }],
      [["users", "2"], { id: "fn-user", args: ["2"] }],
    ]);
  });

  test("treats malformed JSON and wrong-shaped reports as no report", () => {
    const badJson = new Request("https://acw.rest/_server", {
      method: "POST",
      headers: { "X-Query-Flight": "{not json" },
    });
    for (const request of [
      badJson,
      requestWithFlightReport({}),
      requestWithFlightReport(null),
      requestWithFlightReport([]),
      requestWithFlightReport({ i: "not-an-array", r: [] }),
      requestWithFlightReport({ i: ["hash"], r: "not-an-array" }),
    ]) {
      const plan = planFlightCollection(request, ["users"]);
      expect(plan.skip(["users"])).toBe(false);
      expect(plan.recipes).toEqual([]);
    }
  });

  test("filters invalid recipe entries inside an otherwise valid report", () => {
    const request = requestWithFlightReport({
      i: [hashKey(["users"]), 123],
      r: [
        [["users", "1"], { id: "fn-user", args: ["1"] }],
        [["users", "2"], null],
        [["users", "3"], { id: "fn-user", args: "not-an-array" }],
        [["users", "4"], { id: "fn-user", args: [] }],
      ],
    });
    const plan = planFlightCollection(request, ["users"]);

    expect(plan.skip(["users"])).toBe(false);
    expect(plan.recipes).toEqual([
      [["users", "1"], { id: "fn-user", args: ["1"] }],
      [["users", "4"], { id: "fn-user", args: [] }],
    ]);
  });
});

describe("flight gate", () => {
  test("is keyed per QueryClient and defaults to not skipping", () => {
    const first = new QueryClient();
    const second = new QueryClient();
    const skip = vi.fn((key: QueryKey) => key[0] === "users");

    expect(flightGateSkips(first, ["users"])).toBe(false);
    setFlightGate(first, skip);
    expect(flightGateSkips(first, ["users"])).toBe(true);
    expect(flightGateSkips(first, ["shop"])).toBe(false);
    expect(flightGateSkips(second, ["users"])).toBe(false);
  });
});
