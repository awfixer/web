import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import { expectNoAxeViolations } from "../test/a11y";
import PodSubscribe from "./PodSubscribe";

describe("<PodSubscribe />", () => {
  test("points readers at the account notifications panel", () => {
    const { getByRole, getByText } = render(() => <PodSubscribe />);

    expect(getByText(/turn on The Podcast under Notifications/)).toBeInTheDocument();

    expect(getByRole("link", { name: "Manage pod emails" })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href",
      "/signup?redirect=%2Faccount",
    );
  });

  test("passes component-level axe checks", async () => {
    const { container } = render(() => <PodSubscribe />);
    await expectNoAxeViolations(container);
  });
});
