import { describe, expect, test } from "vitest";

import {
  getPodEpisode,
  podEpisodeNeighbours,
  podEpisodeState,
  podEpisodes,
  podProgress,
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
      expect(episode.about?.length ?? 0).toBeGreaterThan(0);
    }
  });

  test("nothing is released, so every card says so", () => {
    for (const episode of podEpisodes) {
      expect(episode.audioUrl).toBeUndefined();
      expect(podEpisodeState(episode)).toBe("not out yet");
    }
    // Only the trailer has a known length; invented runtimes are not honest.
    expect(podEpisodes.find((e) => e.kind === "trailer")?.runtime).toBe("02:08");
    for (const episode of podEpisodes) {
      if (episode.kind === "episode") {
        expect(episode.runtime).toBeUndefined();
      }
    }
  });

  test("each episode lists the paperwork it will read; the trailer does not spoil its structure", () => {
    const trailer = getPodEpisode("trailer");
    expect(trailer?.docket ?? []).toHaveLength(0);
    expect(trailer?.transcript ?? []).toHaveLength(0);

    for (const episode of podEpisodes) {
      if (episode.kind !== "episode") continue;
      expect(episode.docket).toHaveLength(3);
    }
  });

  test("counts released episodes, not planned ones, and excludes the trailer", () => {
    const progress = podProgress();
    expect(progress).toMatchObject({ written: 5, released: 0, total: 10 });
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
