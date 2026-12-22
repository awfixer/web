import { describe, expect, test } from "vitest";

import {
  getPodEpisode,
  podEpisodeNeighbours,
  podEpisodes,
  podShow,
} from "./pod";

describe("pod data", () => {
  test("keeps slugs and episode numbers unique and complete", () => {
    expect(new Set(podEpisodes.map((episode) => episode.slug)).size).toBe(
      podEpisodes.length,
    );
    expect(new Set(podEpisodes.map((episode) => episode.number)).size).toBe(
      podEpisodes.length,
    );
    expect(podEpisodes.map((episode) => episode.number)).toEqual([
      "00",
      "01",
      "02",
      "03",
      "04",
      "05",
    ]);
    for (const episode of podEpisodes) {
      expect(episode.title.length).toBeGreaterThan(0);
      expect(episode.dek.length).toBeGreaterThan(0);
      expect(episode.tag.length).toBeGreaterThan(0);
      expect(episode.runtime.length).toBeGreaterThan(0);
    }
    expect(podShow.season.totalEpisodes).toBe(10);
  });

  test("looks up episodes by slug and walks the season in order", () => {
    const trailer = getPodEpisode("trailer");
    expect(trailer).toMatchObject({ number: "00", kind: "trailer" });
    expect(getPodEpisode("not-a-real-episode")).toBeUndefined();

    expect(podEpisodeNeighbours("trailer")).toMatchObject({
      previous: undefined,
      next: { slug: "nobody-read-the-clause" },
    });
    expect(podEpisodeNeighbours("signed-twice")).toMatchObject({
      previous: { slug: "nobody-read-the-clause" },
      next: { slug: "the-interview-was-the-evidence" },
    });
    expect(podEpisodeNeighbours("the-right-to-remain-quiet")).toMatchObject({
      previous: { slug: "the-apology-had-a-lawyer" },
      next: undefined,
    });
    expect(podEpisodeNeighbours("missing")).toEqual({});
  });
});
