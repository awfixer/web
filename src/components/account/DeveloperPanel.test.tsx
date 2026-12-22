import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { expectNoAxeViolations } from "../../test/a11y";
import { TestRouter, createTestRouter } from "../../test/router";
import DeveloperPanel from "./DeveloperPanel";

const authMocks = vi.hoisted(() => ({
  apiKey: {
    list: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
  token: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({ authClient: authMocks }));

const keyRow = {
  id: "key_1",
  configId: "default",
  name: "CLI",
  start: "acw_ab",
  prefix: "acw_",
  enabled: true,
  createdAt: new Date("2026-12-20T00:00:00.000Z"),
  lastRequest: null,
  expiresAt: null,
};

function renderPanel() {
  const router = createTestRouter("/");
  return render(() => (
    <TestRouter router={router}>
      <main>
        <h1>Your account</h1>
        <h2>Account settings</h2>
        <DeveloperPanel />
      </main>
    </TestRouter>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.apiKey.list.mockResolvedValue({
    data: { apiKeys: [keyRow], total: 1, limit: 50, offset: 0 },
    error: null,
  });
  authMocks.apiKey.create.mockResolvedValue({
    data: { id: "key_2", key: "acw_secret_value", name: "Backup" },
    error: null,
  });
  authMocks.apiKey.delete.mockResolvedValue({
    data: { success: true },
    error: null,
  });
  authMocks.token.mockResolvedValue({
    data: { token: "jwt.header.payload" },
    error: null,
  });
});

describe("<DeveloperPanel />", () => {
  test("lists API keys and revokes one with confirmation", async () => {
    const { getByRole, getByText } = renderPanel();
    flush();

    await vi.waitFor(() => {
      expect(authMocks.apiKey.list).toHaveBeenCalled();
      expect(getByRole("button", { name: /Revoke CLI/ })).toBeInTheDocument();
      expect(getByText(/never used/)).toBeInTheDocument();
    });

    fireEvent.click(getByRole("button", { name: /Revoke/ }));
    flush();
    fireEvent.click(getByRole("button", { name: "Confirm revoke" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.apiKey.delete).toHaveBeenCalledWith({ keyId: "key_1" });
      expect(getByText("API key revoked.")).toBeInTheDocument();
    });
  });

  test("creates a key with an expiry and shows the secret once", async () => {
    const { getByLabelText, getByRole, getByText } = renderPanel();
    flush();
    await vi.waitFor(() => expect(authMocks.apiKey.list).toHaveBeenCalled());

    fireEvent.input(getByLabelText("Key name"), {
      target: { value: "Backup" },
    });
    fireEvent.change(getByLabelText("Expiry"), {
      target: { value: "30" },
    });
    fireEvent.submit(
      getByRole("button", { name: "Create API key" }).closest("form")!,
    );
    flush();

    await vi.waitFor(() => {
      expect(authMocks.apiKey.create).toHaveBeenCalledWith({
        name: "Backup",
        expiresIn: 30 * 24 * 60 * 60,
      });
      expect(getByText("acw_secret_value")).toBeInTheDocument();
      expect(getByText("Copy this key now")).toBeInTheDocument();
    });
  });

  test("issues a short-lived JWT", async () => {
    const { getByRole, getByText } = renderPanel();
    flush();
    await vi.waitFor(() => expect(authMocks.apiKey.list).toHaveBeenCalled());

    fireEvent.click(getByRole("button", { name: "Issue JWT" }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.token).toHaveBeenCalled();
      expect(getByText("jwt.header.payload")).toBeInTheDocument();
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPanel();
    await expectNoAxeViolations(container);
  });
});
