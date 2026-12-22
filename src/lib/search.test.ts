import { describe, expect, test } from "vitest";

import { searchString } from "./search";

describe("searchString", () => {
  test("keeps non-empty strings", () => {
    expect(searchString("spotify")).toBe("spotify");
    expect(searchString("https://dash.acw.rest/")).toBe(
      "https://dash.acw.rest/",
    );
  });

  test("accepts the numbers and booleans the router parser produces", () => {
    expect(searchString(1)).toBe("1");
    expect(searchString(0)).toBe("0");
    expect(searchString(true)).toBe("true");
    expect(searchString(false)).toBe("false");
  });

  test("drops empty and unusable values", () => {
    expect(searchString("")).toBeUndefined();
    expect(searchString(undefined)).toBeUndefined();
    expect(searchString(null)).toBeUndefined();
    expect(searchString(Number.NaN)).toBeUndefined();
    expect(searchString({})).toBeUndefined();
    expect(searchString([])).toBeUndefined();
  });
});
