import { render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import OneTimeTokenPage from "./OneTimeTokenPage";

const authMocks = vi.hoisted(() => ({
  oneTimeToken: { verify: vi.fn() },
}));

vi.mock("../lib/auth-client", () => ({ authClient: authMocks }));

function renderPage(props: { token?: string; redirect?: string }) {
  const router = createTestRouter("/one-time-token");
  return render(() => (
    <TestRouter router={router}>
      <OneTimeTokenPage {...props} />
    </TestRouter>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("<OneTimeTokenPage />", () => {
  test("verifies the token and redirects to the target", async () => {
    authMocks.oneTimeToken.verify.mockResolvedValue({
      data: { user: { id: "user_1" } },
      error: null,
    });
    const { getByText } = renderPage({
      token: "tok_123",
      redirect: "/account?verified=1",
    });
    flush();

    await vi.waitFor(() => {
      expect(authMocks.oneTimeToken.verify).toHaveBeenCalledWith({
        token: "tok_123",
      });
      expect(getByText("Signed in")).toBeInTheDocument();
    });
  });

  test("shows an error for an invalid token", async () => {
    authMocks.oneTimeToken.verify.mockResolvedValue({
      data: null,
      error: { message: "Invalid token" },
    });
    const { getByRole } = renderPage({ token: "bad" });
    flush();

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent("Invalid token");
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPage({});
    await expectNoAxeViolations(container);
  });
});
