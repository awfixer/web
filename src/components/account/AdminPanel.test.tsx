import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { expectNoAxeViolations } from "../../test/a11y";
import { TestRouter, createTestRouter } from "../../test/router";
import AdminPanel from "./AdminPanel";

const authMocks = vi.hoisted(() => ({
  admin: {
    listUsers: vi.fn(),
    banUser: vi.fn(),
    unbanUser: vi.fn(),
    revokeUserSessions: vi.fn(),
  },
}));

vi.mock("../../lib/auth-client", () => ({ authClient: authMocks }));

const users = [
  {
    id: "user_1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "user",
    banned: false,
    emailVerified: true,
    createdAt: new Date("2026-12-20T00:00:00.000Z"),
  },
  {
    id: "admin_1",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    banned: false,
    emailVerified: true,
    createdAt: new Date("2026-12-21T00:00:00.000Z"),
  },
];

function renderPanel() {
  const router = createTestRouter("/");
  return render(() => (
    <TestRouter router={router}>
      <main>
        <h1>Your account</h1>
        <h2>Administration</h2>
        <AdminPanel currentUserId="admin_1" />
      </main>
    </TestRouter>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.admin.listUsers.mockResolvedValue({
    data: { users, total: users.length, limit: 50, offset: 0 },
    error: null,
  });
  authMocks.admin.banUser.mockResolvedValue({
    data: { user: { ...users[0], banned: true } },
    error: null,
  });
  authMocks.admin.revokeUserSessions.mockResolvedValue({
    data: { success: true },
    error: null,
  });
});

describe("<AdminPanel />", () => {
  test("lists users and bans/unbans and revokes sessions", async () => {
    const { getByRole, getByText, queryByRole } = renderPanel();
    flush();

    await vi.waitFor(() => {
      expect(authMocks.admin.listUsers).toHaveBeenCalled();
      expect(getByText("Ada Lovelace")).toBeInTheDocument();
      expect(
        getByRole("button", {
          name: "Revoke sessions for admin@example.com",
        }),
      ).toBeInTheDocument();
    });

    // The current admin cannot ban themselves.
    expect(queryByRole("button", { name: /Ban admin@example.com/ })).toBeNull();

    fireEvent.click(getByRole("button", { name: /Ban ada@example.com/ }));
    flush();

    await vi.waitFor(() => {
      expect(authMocks.admin.banUser).toHaveBeenCalledWith({
        userId: "user_1",
        banReason: "Banned by an acw administrator",
      });
      expect(getByText("User banned.")).toBeInTheDocument();
    });

    fireEvent.click(
      getByRole("button", { name: /Revoke sessions for ada@example.com/ }),
    );
    flush();

    await vi.waitFor(() => {
      expect(authMocks.admin.revokeUserSessions).toHaveBeenCalledWith({
        userId: "user_1",
      });
      expect(
        getByText("Sessions revoked for ada@example.com."),
      ).toBeInTheDocument();
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPanel();
    await expectNoAxeViolations(container);
  });
});
