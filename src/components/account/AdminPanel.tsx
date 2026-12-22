import { For, Show, createSignal, onSettled } from "solid-js";

import { authClient } from "../../lib/auth-client";
import { captureException } from "../../lib/sentry-client";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  banned?: boolean | null;
  banReason?: string | null;
  emailVerified?: boolean;
  createdAt?: string | Date | null;
}

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function AdminPanel(props: { currentUserId: string }) {
  const [users, setUsers] = createSignal<AdminUser[]>([]);
  const [total, setTotal] = createSignal(0);
  const [loading, setLoading] = createSignal(true);
  const [busyUserId, setBusyUserId] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [status, setStatus] = createSignal<string | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const result = await authClient.admin.listUsers({
        query: { limit: 50, sortBy: "createdAt", sortDirection: "desc" },
      });
      if (result.error) {
        setError(errorText(result.error, "Could not load users."));
        return;
      }
      const rows = (result.data?.users ?? []).map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role ?? null,
        banned: user.banned ?? null,
        banReason: user.banReason ?? null,
        emailVerified: Boolean(user.emailVerified),
        createdAt: user.createdAt ?? null,
      }));
      setUsers(rows);
      setTotal(result.data?.total ?? rows.length);
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "adminListUsers" },
      });
      setError("Could not load users. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function toggleBan(user: AdminUser) {
    if (busyUserId()) return;
    setBusyUserId(user.id);
    setError(null);
    setStatus(null);
    try {
      const result = user.banned
        ? await authClient.admin.unbanUser({ userId: user.id })
        : await authClient.admin.banUser({
            userId: user.id,
            banReason: "Banned by an acw administrator",
          });
      if (result.error) {
        setError(errorText(result.error, "Could not update the user."));
        return;
      }
      await loadUsers();
      setStatus(user.banned ? "User unbanned." : "User banned.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "adminBanUser" },
      });
      setError("Could not update the user. Try again.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function revokeSessions(user: AdminUser) {
    if (busyUserId()) return;
    setBusyUserId(user.id);
    setError(null);
    setStatus(null);
    try {
      const result = await authClient.admin.revokeUserSessions({
        userId: user.id,
      });
      if (result.error) {
        setError(errorText(result.error, "Could not revoke sessions."));
        return;
      }
      setStatus(`Sessions revoked for ${user.email}.`);
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "adminRevokeSessions" },
      });
      setError("Could not revoke sessions. Try again.");
    } finally {
      setBusyUserId(null);
    }
  }

  onSettled(() => {
    void loadUsers();
  });

  return (
    <AccountPanel
      id="account-admin"
      title="Admin"
      wide
      badge={<span class="account-badge caps">Users</span>}
    >
      <p class="account-muted">
        Recent accounts. Banning a user also revokes their sessions. Showing{" "}
        {users().length} of {total()}.
      </p>

      <Show
        when={!loading()}
        fallback={
          <p class="account-muted" role="status">
            Loading users…
          </p>
        }
      >
        <Show
          when={users().length > 0}
          fallback={<p class="account-muted">No users yet.</p>}
        >
          <ul class="account-list">
            <For each={users()}>
              {(user) => (
                <li class="account-list-row">
                  <div class="account-list-copy">
                    <span class="account-list-title">
                      {user.name || "Unnamed user"}
                    </span>
                    <span class="account-muted account-list-meta">
                      {user.email} / {user.role || "user"} / joined{" "}
                      <AccountTime value={user.createdAt ?? null} />
                      {user.emailVerified ? " / verified" : " / unverified"}
                    </span>
                    <Show when={user.banned}>
                      <span class="account-tag caps">Banned</span>
                    </Show>
                  </div>
                  <span class="account-payment-actions">
                    <button
                      type="button"
                      class="account-text-button"
                      aria-label={`Revoke sessions for ${user.email}`}
                      onClick={() => void revokeSessions(user)}
                      disabled={busyUserId() !== null}
                    >
                      Revoke sessions
                    </button>
                    <Show when={user.id !== props.currentUserId}>
                      <button
                        type="button"
                        class={[
                          "account-text-button",
                          {
                            "account-text-button-danger": !user.banned,
                          },
                        ]}
                        aria-label={`${user.banned ? "Unban" : "Ban"} ${user.email}`}
                        onClick={() => void toggleBan(user)}
                        disabled={busyUserId() !== null}
                      >
                        {user.banned ? "Unban" : "Ban"}
                      </button>
                    </Show>
                  </span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <Show when={status()}>
        {(message) => (
          <p class="account-muted" role="status">
            {message()}
          </p>
        )}
      </Show>
      <Show when={error()}>
        {(message) => (
          <p class="shop-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
    </AccountPanel>
  );
}
