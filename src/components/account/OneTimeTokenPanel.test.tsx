import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { expectNoAxeViolations } from "../../test/a11y";
import { TestRouter, createTestRouter } from "../../test/router";
import OneTimeTokenPanel from "./OneTimeTokenPanel";

const authMocks = vi.hoisted(() => ({
  oneTimeToken: { generate: vi.fn() },
}));

vi.mock("../../lib/auth-client", () => ({ authClient: authMocks }));

function renderPanel() {
  const router = createTestRouter("/");
  return render(() => (
    <TestRouter router={router}>
      <main>
        <h1>Your account</h1>
        <h2>Account settings</h2>
        <OneTimeTokenPanel />
      </main>
    </TestRouter>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.oneTimeToken.generate.mockResolvedValue({
    data: { token: "tok_secret" },
    error: null,
  });
});

describe("<OneTimeTokenPanel />", () => {
  test("generates and displays a single-use sign-in link", async () => {
    const { getByRole, getByText } = renderPanel();
    fireEvent.click(
      getByRole("button", { name: "Generate one-time link" }),
    );
    flush();

    await vi.waitFor(() => {
      expect(authMocks.oneTimeToken.generate).toHaveBeenCalled();
      expect(getByText(/\/one-time-token\?token=tok_secret/)).toBeInTheDocument();
    });
    expect(getByRole("link", { name: "Open link" }).getAttribute("href")).toContain(
      "/one-time-token?token=tok_secret",
    );
  });

  test("shows an error when generation fails", async () => {
    authMocks.oneTimeToken.generate.mockResolvedValue({
      data: null,
      error: { message: "Nope." },
    });
    const { getByRole } = renderPanel();
    fireEvent.click(
      getByRole("button", { name: "Generate one-time link" }),
    );
    flush();

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent("Nope.");
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPanel();
    await expectNoAxeViolations(container);
  });
});
