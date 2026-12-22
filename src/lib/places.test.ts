import { describe, expect, test } from "vitest";

import { getPlace, places } from "./places";

describe("places", () => {
  test("loads and sorts place files with frontmatter metadata", () => {
    expect(places.length).toBeGreaterThan(0);
    expect(places.map((place) => place.name)).toEqual(
      places
        .map((place) => place.name)
        .sort((a, b) => a.localeCompare(b)),
    );
    expect(getPlace("4chan")).toMatchObject({
      name: "4chan",
      type: "website",
      excerpt: "4chan is the origin of all internet culture.",
    });
    expect(getPlace("missing")).toBeUndefined();
  });
});
