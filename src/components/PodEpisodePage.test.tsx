import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import { expectNoAxeViolations } from "../test/a11y";
import PodEpisodePage, { EpisodeBody } from "./PodEpisodePage";

function renderEpisode(slug: string) {
  return render(() => <PodEpisodePage slug={slug} />);
}

describe("<PodEpisodePage />", () => {
  test("renders the trailer document with season navigation and no fake audio", () => {
    const { getByRole, queryByRole, container } = renderEpisode("trailer");

    expect(
      getByRole("heading", { level: 1, name: "The trailer" }),
    ).toBeInTheDocument();
    expect(container.textContent).toContain("Audio at launch.");
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelectorAll(".pod-point")).toHaveLength(3);

    expect(
      queryByRole("link", { name: /previous/i }),
    ).toBeNull();
    const next = getByRole("link", { name: /01 \/ next/i });
    expect(next).toHaveAttribute("href", "/pod/nobody-read-the-clause");

    expect(getByRole("link", { name: "Pod" })).toHaveAttribute("href", "/pod");
  });

  test("renders an episode with previous and next links", () => {
    const { getByRole } = renderEpisode("signed-twice");

    expect(
      getByRole("heading", { level: 1, name: "You can’t sue if you signed twice." }),
    ).toBeInTheDocument();
    expect(getByRole("link", { name: /01 \/ previous/i })).toHaveAttribute(
      "href",
      "/pod/nobody-read-the-clause",
    );
    expect(getByRole("link", { name: /03 \/ next/i })).toHaveAttribute(
      "href",
      "/pod/the-interview-was-the-evidence",
    );
  });

  test("shows a useful 404 for an unknown slug", () => {
    const { getByRole } = renderEpisode("not-here");

    expect(
      getByRole("heading", { level: 1, name: "Not found." }),
    ).toBeInTheDocument();
    expect(getByRole("link", { name: "Back to the podcast" })).toHaveAttribute(
      "href",
      "/pod",
    );
  });

  test("renders native audio and transcript sections when the data has them", () => {
    const { getByRole, container } = render(() => (
      <EpisodeBody
        episode={{
          slug: "with-audio",
          number: "06",
          kind: "episode",
          title: "An episode with audio.",
          dek: "It has a player.",
          tag: "contract",
          runtime: "30 min",
          audioUrl: "https://example.com/episode.mp3",
          about: ["About the episode."],
          transcript: [
            {
              heading: "Part one",
              paragraphs: ["First paragraph.", "Second paragraph."],
            },
          ],
        }}
      />
    ));

    const audio = container.querySelector("audio");
    expect(audio).not.toBeNull();
    expect(audio).toHaveAttribute("controls");
    expect(audio).toHaveAttribute("src", "https://example.com/episode.mp3");
    expect(audio).toHaveAttribute("aria-label", "An episode with audio. audio");
    expect(
      getByRole("heading", { level: 2, name: "Transcript" }),
    ).toBeInTheDocument();
    expect(container.textContent).toContain("Second paragraph.");
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderEpisode("trailer");
    await expectNoAxeViolations(container);
  });
});
