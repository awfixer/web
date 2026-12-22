import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { Account } from "../server/account";
import { accountQuery, createQueryClient } from "../lib/queries";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import DevicePage from "./DevicePage";

const authMocks = vi.hoisted(() => {
  const device = Object.assign(vi.fn(), {
    approve: vi.fn(),
    deny: vi.fn(),
  });
  return { device };
});

vi.mock("../lib/auth-client", () => ({ authClient: authMocks }));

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
  passkeys: [],
  createdAt: "2026-12-21T00:00:00.000Z",
};

function renderDevice(initialCode?: string) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(accountQuery().queryKey, account);
  const router = createTestRouter("/device");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <DevicePage initialCode={initialCode} />
      </TestRouter>
    </QueryClientProvider>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("<DevicePage />", () => {
  test("checks a code, shows the request details, and approves it", async () => {
    authMocks.device.mockResolvedValue({
      data: {
        user_code: "ABCDEFGH",
        status: "pending",
        client_id: "acw-cli",
        scope: "openid",
      },
      error: null,
    });
    authMocks.device.approve.mockResolvedValue({
      data: { success: true },
      error: null,
    });
    const { getByLabelText, getByRole, getByText } = renderDevice();

    fireEvent.input(getByLabelText("Device code"), {
      target: { value: "abcdefgh" },
    });
    flush();
    fireEvent.submit(getByRole("button", { name: "Check code" }).closest("form")!);
    flush();

    await vi.waitFor(() => {
      expect(authMocks.device).toHaveBeenCalledWith({
        query: { user_code: "ABCDEFGH" },
      });
      expect(getByText("acw-cli")).toBeInTheDocument();
      expect(getByText("openid")).toBeInTheDocument();
      expect(getByText(/Only approve this if you started signing in/)).toBeInTheDocument();
    });

    fireEvent.click(getByRole("button", { name: "Approve device" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.device.approve).toHaveBeenCalledWith({
        userCode: "ABCDEFGH",
      });
      expect(getByText("Approved. You can return to the device.")).toBeInTheDocument();
    });
  });

  test("auto-checks the code from the verification link", async () => {
    authMocks.device.mockResolvedValue({
      data: {
        user_code: "ABCDEFGH",
        status: "pending",
        client_id: "acw-cli",
      },
      error: null,
    });
    const { getByText } = renderDevice("ABCDEFGH");
    flush();

    await vi.waitFor(() => {
      expect(authMocks.device).toHaveBeenCalledWith({
        query: { user_code: "ABCDEFGH" },
      });
      expect(getByText("acw-cli")).toBeInTheDocument();
    });
  });

  test("shows errors from the API", async () => {
    authMocks.device.mockResolvedValue({
      data: null,
      error: { message: "That device code is invalid or expired." },
    });
    const { getByLabelText, getByRole } = renderDevice();
    fireEvent.input(getByLabelText("Device code"), {
      target: { value: "NOPE" },
    });
    flush();
    fireEvent.submit(getByRole("button", { name: "Check code" }).closest("form")!);
    flush();

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent(
        "That device code is invalid or expired.",
      );
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderDevice();
    await expectNoAxeViolations(container);
  });
});
