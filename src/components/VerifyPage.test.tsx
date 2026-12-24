import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import VerifyPage from "./VerifyPage";
import { expectNoAxeViolations } from "../test/a11y";

describe("<VerifyPage />", () => {
  test("landing page explains prerequisites and links to the OAuth start", () => {
    const { getByRole, container } = render(() => (
      <VerifyPage result="verified" tier="pro" />
    ));

    expect(getByRole("heading", { level: 1, name: "You're verified" })).toBeInTheDocument();
    expect(container.textContent).toContain("Pro");
    expect(container.textContent).toContain("Verified role");
  });

  test("landing state links to Connections, subscriptions, and Discord start", () => {
    const { getByRole, container } = render(() => <VerifyPage />);

    expect(
      getByRole("heading", { level: 1, name: "Verify for the Discord server" }),
    ).toBeInTheDocument();
    const start = getByRole("link", { name: "Continue with Discord" });
    expect(start).toHaveAttribute("href", "/verify/start");
    const connections = getByRole("link", { name: "Connections" });
    expect(connections).toHaveAttribute("href", "/dash/connections");
    expect(
      getByRole("link", { name: "Join the Discord server" }),
    ).toHaveAttribute("href", "https://l.acw.rest/discord");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });

  test("no-subscription state sends users to subscriptions and shop", () => {
    const { getByRole, container } = render(() => (
      <VerifyPage result="no_subscription" />
    ));

    expect(
      getByRole("heading", { level: 1, name: "No active subscription" }),
    ).toBeInTheDocument();
    expect(
      getByRole("link", { name: "Subscriptions" }),
    ).toHaveAttribute("href", "/dash/subscriptions");
    expect(getByRole("link", { name: "shop" })).toHaveAttribute(
      "href",
      "/things",
    );
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  test("not-linked state links to Connections and offers a retry", () => {
    const { getByRole } = render(() => <VerifyPage result="not_linked" />);

    expect(
      getByRole("heading", { level: 1, name: "Link Discord first" }),
    ).toBeInTheDocument();
    expect(getByRole("link", { name: "Open Connections" })).toBeInTheDocument();
    expect(
      getByRole("link", { name: "Continue with Discord" }),
    ).toBeInTheDocument();
  });

  test("expired-state error uses an alert and retry button", () => {
    const { getByRole } = render(() => (
      <VerifyPage result="error" code="state" />
    ));

    expect(
      getByRole("heading", { level: 1, name: "Verification expired" }),
    ).toBeInTheDocument();
    expect(getByRole("alert")).toHaveTextContent(/start again/i);
    expect(getByRole("link", { name: "Try again" })).toBeInTheDocument();
  });

  test("passes component-level axe checks in every state", async () => {
    const states = [
      { result: undefined, code: undefined, tier: undefined },
      { result: "verified", tier: "max", code: undefined },
      { result: "no_subscription", tier: undefined, code: undefined },
      { result: "not_linked", tier: undefined, code: undefined },
      { result: "error", tier: undefined, code: "sync" },
    ];
    for (const state of states) {
      const { container, unmount } = render(() => (
        <VerifyPage result={state.result} tier={state.tier} code={state.code} />
      ));
      await expectNoAxeViolations(container);
      unmount();
    }
  });
});
