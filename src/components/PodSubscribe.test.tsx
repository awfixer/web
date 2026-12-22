import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import { expectNoAxeViolations } from "../test/a11y";
import PodSubscribe from "./PodSubscribe";

describe("<PodSubscribe />", () => {
  test("offers one button into the account toggle, not a maze of links", () => {
    const { getByRole, container } = render(() => <PodSubscribe />);

    const actions = container.querySelectorAll(".pod-actions a");
    expect(actions).toHaveLength(1);

    const button = getByRole("link", { name: "Turn on pod emails" });
    expect(button).toHaveAttribute("href", "/dash/notifications");

    expect(container.textContent).toContain("one toggle under Notifications");
    expect(container.textContent).toContain("not a mailing list");
  });

  test("passes component-level axe checks", async () => {
    const { container } = render(() => <PodSubscribe />);
    await expectNoAxeViolations(container);
  });
});
