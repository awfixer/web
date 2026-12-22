import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { accountQuery, createQueryClient } from "../lib/queries";
import { TestRouter, createTestRouter } from "../test/router";
import Nav from "./Nav";

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  }
});

function renderNav() {
  const queryClient = createQueryClient();
  queryClient.setQueryData(accountQuery().queryKey, null);
  const router = createTestRouter("/");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <Nav />
      </TestRouter>
    </QueryClientProvider>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("<Nav />", () => {
  test("signing in from the root goes to the dashboard without a root redirect", () => {
    const { getByRole } = renderNav();
    fireEvent.click(getByRole("button", { name: "Open menu — Home" }));
    flush();

    const signIn = getByRole("link", { name: "Sign in" });
    const signUp = getByRole("link", { name: "Sign up" });
    expect(signIn).toHaveAttribute("href", "/login");
    expect(signUp).toHaveAttribute("href", "/signup");
  });
});
