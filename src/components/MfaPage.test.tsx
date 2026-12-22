import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { Account } from "../server/account";
import { accountQuery, createQueryClient } from "../lib/queries";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import MfaPage from "./MfaPage";

const authMocks = vi.hoisted(() => ({
  passkey: { addPasskey: vi.fn() },
  signIn: { passkey: vi.fn() },
  sendVerificationEmail: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("../lib/auth-client", () => ({ authClient: authMocks }));

const baseAccount: Account = {
  id: "user_test",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  mfaVerified: false,
    stepUpAt: null,
    stepUpFresh: false,
  role: "user",
  isAdmin: false,
  passkeys: [],
  createdAt: "2026-12-21T00:00:00.000Z",
};

function renderMfa(
  account: Account,
  props: { redirect?: string; verified?: string } = {},
) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(accountQuery().queryKey, account);
  const router = createTestRouter("/mfa");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <MfaPage {...props} />
      </TestRouter>
    </QueryClientProvider>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("<MfaPage />", () => {
  test("prompts to verify an unverified email and resends to the MFA callback", async () => {
    authMocks.sendVerificationEmail.mockResolvedValue({ error: null });
    const { getByRole, getByText } = renderMfa({
      ...baseAccount,
      emailVerified: false,
    });

    expect(
      getByRole("heading", { level: 1, name: "Verify your email" }),
    ).toBeInTheDocument();
    fireEvent.click(
      getByRole("button", { name: "Resend verification email" }),
    );
    flush();

    await vi.waitFor(() => {
      expect(authMocks.sendVerificationEmail).toHaveBeenCalledWith({
        email: "ada@example.com",
        callbackURL: "/mfa?verified=1",
      });
      expect(
        getByText("Sent. Check your inbox for a fresh verification link."),
      ).toBeInTheDocument();
    });
  });

  test("sets up the first passkey with a new verified session", async () => {
    authMocks.passkey.addPasskey.mockResolvedValue({
      data: null,
      error: { message: "Passkey prompt was cancelled." },
    });
    const { getByRole, getByText } = renderMfa(baseAccount, {
      verified: "1",
    });

    expect(
      getByRole("heading", { level: 1, name: "Set up your passkey" }),
    ).toBeInTheDocument();
    expect(getByText("Email verified")).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "Create passkey" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.passkey.addPasskey).toHaveBeenCalledWith({
        createSession: true,
      });
      expect(getByRole("alert")).toHaveTextContent(
        "Passkey prompt was cancelled.",
      );
    });
  });

  test("verifies an existing passkey after password sign-in", async () => {
    authMocks.signIn.passkey.mockResolvedValue({
      data: null,
      error: { message: "Passkey verification failed." },
    });
    const { getByRole } = renderMfa({
      ...baseAccount,
      passkeys: [
        {
          id: "pk_1",
          name: "Laptop",
          provider: "Device passkey",
          createdAt: "2026-12-21T00:00:00.000Z",
          backedUp: false,
          deviceType: "singleDevice",
        },
      ],
    });

    expect(
      getByRole("heading", { level: 1, name: "Verify with your passkey" }),
    ).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "Use passkey" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.signIn.passkey).toHaveBeenCalled();
      expect(getByRole("alert")).toHaveTextContent(
        "Passkey verification failed.",
      );
    });
  });

  test("passes component-level axe checks for the setup step", async () => {
    const { container } = renderMfa(baseAccount);
    await expectNoAxeViolations(container);
  });
});
