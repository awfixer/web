import { render } from "@solidjs/testing-library";
import { describe, expect, test } from "vitest";

import NoiseGate from "./NoiseGate";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";

function renderGate(props: {
  message?: string | null;
  redirect: string;
  headingLevel?: 1 | 2;
}) {
  const router = createTestRouter("/noise");
  return render(() => (
    <TestRouter router={router}>
      <NoiseGate {...props} />
    </TestRouter>
  ));
}

describe("<NoiseGate />", () => {
  test("labels the gate section with an h2 by default and carries the redirect", () => {
    const { container, getByRole } = renderGate({ redirect: "/noise/secret" });

    const heading = getByRole("heading", { level: 2, name: "Sign in to read Noise" });
    const section = container.querySelector("section.noise-gate");
    expect(section).toHaveAttribute("aria-labelledby", heading.id);
    expect(section?.textContent).toContain("Noise is for account members.");

    const signIn = getByRole("link", { name: "Sign in" });
    const signUp = getByRole("link", { name: "Create account" });
    expect(new URL(signIn.getAttribute("href")!, "https://acw.rest")).toMatchObject({
      pathname: "/login",
      search: "?redirect=%2Fnoise%2Fsecret",
    });
    expect(new URL(signUp.getAttribute("href")!, "https://acw.rest")).toMatchObject({
      pathname: "/signup",
      search: "?redirect=%2Fnoise%2Fsecret",
    });
  });

  test("renders an h1 when the gate owns the page heading and uses the custom message", () => {
    const { getByRole, queryByRole } = renderGate({
      redirect: "/noise/secret",
      headingLevel: 1,
      message: "Custom gate copy.",
    });

    expect(
      getByRole("heading", { level: 1, name: "Sign in to read Noise" }),
    ).toBeInTheDocument();
    expect(queryByRole("heading", { level: 2 })).toBeNull();
    expect(getByRole("region").textContent).toContain("Custom gate copy.");
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderGate({
      redirect: "/noise/secret",
      headingLevel: 1,
    });
    await expectNoAxeViolations(container);
  });
});
