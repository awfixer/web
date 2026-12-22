import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import { expectNoAxeViolations } from "../test/a11y";
import PodHomePage from "./PodHomePage";

function renderPage() {
  return render(() => <PodHomePage />);
}

describe("<PodHomePage />", () => {
  test("renders the masthead, sections, and episode links", () => {
    const { getByRole, container } = renderPage();

    expect(getByRole("heading", { level: 1, name: "the podcast" })).toBeInTheDocument();

    for (const name of [
      "the premise",
      "episodes",
      "trailer",
      "the method",
      "updates",
    ]) {
      expect(getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }

    const start = getByRole("link", { name: "Start with the trailer" });
    expect(start).toHaveAttribute("href", "/pod/trailer");

    const episode = getByRole("link", {
      name: "Nobody read the clause. Everybody agreed to it.",
    });
    expect(episode).toHaveAttribute("href", "/pod/nobody-read-the-clause");

    expect(getByRole("link", { name: "The trailer" })).toHaveAttribute(
      "href",
      "/pod/trailer",
    );
    expect(
      container.querySelectorAll(".pod-episode-list a"),
    ).toHaveLength(6);
    expect(container.querySelector(".pod-episode-arrow")?.tagName).toBe("SPAN");
    expect(
      getByRole("link", { name: "Manage pod emails" }),
    ).toHaveAttribute("href", "/account");

    expect(container.querySelectorAll(".pod-episode-list > li")).toHaveLength(6);
    expect(container.querySelectorAll(".pod-exhibits > li")).toHaveLength(3);
    expect(getByRole("heading", { level: 3, name: "The clause" })).toBeInTheDocument();
    expect(container.querySelector("audio")).toBeNull();
  });

  test("renders monochrome-ready images with dimensions and alt text", () => {
    const { container } = renderPage();
    const images = [...container.querySelectorAll("img")];

    expect(images).toHaveLength(2);
    expect(images[0]).toMatchObject({
      alt: "A condenser microphone on a stand in a recording studio.",
      width: 1200,
      height: 1500,
    });
    expect(images[0]).toHaveAttribute("loading", "lazy");
    expect(images[1]).toMatchObject({
      alt: "A mixing console, headphones and a tape deck in a broadcast studio.",
      width: 1000,
      height: 1250,
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPage();
    await expectNoAxeViolations(container);
  });
});
