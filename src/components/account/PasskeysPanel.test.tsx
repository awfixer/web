import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { Account } from "../../server/account";
import { accountQuery, createQueryClient } from "../../lib/queries";
import { expectNoAxeViolations } from "../../test/a11y";
import { TestRouter, createTestRouter } from "../../test/router";
import PasskeysPanel from "./PasskeysPanel";

const authMocks = vi.hoisted(() => ({
  passkey: {
    addPasskey: vi.fn(),
    deletePasskey: vi.fn(),
  },
}));

vi.mock("../../lib/auth-client", () => ({ authClient: authMocks }));

const account: Account = {
  id: "user_test",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  mfaVerified: true,
    stepUpAt: null,
    stepUpFresh: true,
  role: "user",
  isAdmin: false,
  passkeys: [
    {
      id: "pk_1",
      name: "Laptop",
      provider: "Device passkey",
      createdAt: "2026-12-21T00:00:00.000Z",
      backedUp: false,
      deviceType: "singleDevice",
    },
    {
      id: "pk_2",
      name: null,
      provider: "Google Password Manager",
      createdAt: "2026-12-21T00:00:00.000Z",
      backedUp: true,
      deviceType: "multiDevice",
    },
  ],
  createdAt: "2026-12-21T00:00:00.000Z",
};

function renderPanel(accountData: Account) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(accountQuery().queryKey, accountData);
  const router = createTestRouter("/");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <main>
          <h1>Your account</h1>
          <h2>Account settings</h2>
          <PasskeysPanel />
        </main>
      </TestRouter>
    </QueryClientProvider>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("<PasskeysPanel />", () => {
  test("lists registered passkeys and their providers", () => {
    const { getByRole, getByText } = renderPanel(account);

    expect(
      getByRole("heading", { level: 3, name: "Passkeys" }),
    ).toBeInTheDocument();
    expect(getByText("MFA active")).toBeInTheDocument();
    expect(getByText("Laptop")).toBeInTheDocument();
    expect(getByText("Google Password Manager")).toBeInTheDocument();
    expect(getByText(/synced/)).toBeInTheDocument();
  });

  test("requires another passkey before removing the last one", () => {
    const { getByText, queryByRole } = renderPanel({
      ...account,
      passkeys: [account.passkeys[0]!],
    });

    expect(getByText("Required")).toBeInTheDocument();
    expect(queryByRole("button", { name: "Remove" })).toBeNull();
  });

  test("adds a named passkey and shows errors from the browser prompt", async () => {
    authMocks.passkey.addPasskey.mockResolvedValue({
      data: null,
      error: { message: "Passkey registration was cancelled." },
    });
    const { getByLabelText, getByRole } = renderPanel(account);

    fireEvent.input(getByLabelText("New passkey name (optional)"), {
      target: { value: "Work laptop" },
    });
    fireEvent.click(getByRole("button", { name: "Add passkey" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.passkey.addPasskey).toHaveBeenCalledWith({
        name: "Work laptop",
      });
      expect(getByRole("alert")).toHaveTextContent(
        "Passkey registration was cancelled.",
      );
    });
  });

  test("removes a passkey after confirmation", async () => {
    authMocks.passkey.deletePasskey.mockResolvedValue({
      data: { status: true },
      error: null,
    });
    const { getAllByRole, getByRole } = renderPanel(account);

    const removeButtons = getAllByRole("button", { name: "Remove" });
    fireEvent.click(removeButtons[0]!);
    flush();
    fireEvent.click(getByRole("button", { name: "Confirm remove" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.passkey.deletePasskey).toHaveBeenCalledWith({
        id: "pk_1",
      });
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPanel(account);
    await expectNoAxeViolations(container);
  });
});
