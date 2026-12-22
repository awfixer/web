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
    expect(container.querySelectorAll(".pod-episode-list a")).toHaveLength(6);
    expect(container.querySelector(".pod-episode-arrow")?.tagName).toBe("SPAN");
    expect(
      getByRole("link", { name: "Turn on pod emails" }),
    ).toHaveAttribute("href", "/dash/notifications");

    expect(container.querySelectorAll(".pod-episode-list > li")).toHaveLength(6);
    expect(container.querySelectorAll(".pod-exhibits > li")).toHaveLength(3);
    expect(getByRole("heading", { level: 3, name: "The clause" })).toBeInTheDocument();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  test("tells the truth about what does not exist yet", () => {
    const { container } = renderPage();

    // Visible unreleased state on every card, not small print on detail pages.
    const states = [...container.querySelectorAll(".pod-episode-meta")].map(
      (meta) => meta.textContent,
    );
    expect(states).toHaveLength(6);
    for (const state of states) {
      expect(state).toContain("not out yet");
    }

    // The counter counts episodes, sits under the list, and excludes the trailer.
    const count = container.querySelector(".pod-episodes-count");
    expect(count?.textContent).toContain("5 of 10 written");
    expect(count?.textContent).toContain("0 of 10 released");
    expect(count?.textContent).toContain("no season two");

    // Invented runtimes are gone; only the trailer has a known length.
    expect(container.textContent).not.toContain("52 min");
  });

  test("declares who is making it and who is sponsoring it", () => {
    const { getByRole } = renderPage();

    expect(getByRole("link", { name: "Who is acw" })).toHaveAttribute(
      "href",
      "/who",
    );

    const sponsor = getByRole("complementary", { name: "bill from rights" });
    expect(sponsor.textContent).toContain(
      "Rights are still in stock. All you have to do is come get them.",
    );
    expect(sponsor.textContent).toContain("only sponsor");
  });

  test("draws document specimens instead of stock studio photos", () => {
    const { container } = renderPage();

    const frames = [...container.querySelectorAll(".pod-frame")];
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
      expect(frame.querySelector("svg.pod-doc-art")).not.toBeNull();
      expect(frame.querySelector("figcaption")).not.toBeNull();
      expect(frame.textContent).toContain("real format");
    }
    // The redaction is named: we say who redacted it.
    expect(container.textContent).toContain("redacted by: the landlord");
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPage();
    await expectNoAxeViolations(container);
  });
});
