import { For, Show, createSignal } from "solid-js";
import { useQuery, useQueryClient } from "@tanstack/solid-query";

import { authClient } from "../../lib/auth-client";
import type { AccountPasskey } from "../../lib/account-types";
import { accountQuery } from "../../lib/queries";
import { captureException } from "../../lib/sentry-client";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

function passkeyLabel(passkey: AccountPasskey): string {
  return passkey.name || passkey.provider || "Passkey";
}

export default function PasskeysPanel() {
  const account = useQuery(accountQuery);
  const queryClient = useQueryClient();
  const [adding, setAdding] = createSignal(false);
  const [deleteId, setDeleteId] = createSignal<string | null>(null);
  const [removing, setRemoving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [status, setStatus] = createSignal<string | null>(null);
  const passkeys = () => account.data?.passkeys ?? [];

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: accountQuery().queryKey,
      exact: true,
    });
  }

  async function addPasskey(event: SubmitEvent) {
    event.preventDefault();
    if (adding()) return;
    const form = event.currentTarget as HTMLFormElement;
    const label = String(new FormData(form).get("passkeyName") ?? "").trim();
    setError(null);
    setStatus(null);
    setAdding(true);
    try {
      const result = await authClient.passkey.addPasskey(
        label ? { name: label } : undefined,
      );
      if (result.error) {
        setError(errorText(result.error, "Could not add the passkey."));
        return;
      }
      form.reset();
      await refresh();
      setStatus("Passkey added.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "passkeyAdd" },
      });
      setError(
        errorText(
          cause,
          "Could not add the passkey. Check your connection and try again.",
        ),
      );
    } finally {
      setAdding(false);
    }
  }

  async function removePasskey(id: string) {
    if (removing()) return;
    setError(null);
    setStatus(null);
    setRemoving(true);
    try {
      const result = await authClient.passkey.deletePasskey({ id });
      if (result.error) {
        setError(errorText(result.error, "Could not remove the passkey."));
        return;
      }
      setDeleteId(null);
      await refresh();
      setStatus("Passkey removed.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "passkeyRemove" },
      });
      setError(
        errorText(
          cause,
          "Could not remove the passkey. Check your connection and try again.",
        ),
      );
    } finally {
      setRemoving(false);
    }
  }

  return (
    <AccountPanel
      id="account-passkeys"
      title="Passkeys"
      badge={
        <Show when={account.data?.mfaVerified}>
          <span class="account-badge is-verified caps">MFA active</span>
        </Show>
      }
    >
      <p class="account-muted">
        Every acw account requires a passkey. Use Face ID, Touch ID, Windows
        Hello, a physical security key, or a password manager. Add a second
        passkey before removing your last one.
      </p>

      <Show
        when={passkeys().length > 0}
        fallback={<p class="account-muted">No passkeys registered yet.</p>}
      >
        <ul class="account-list">
          <For each={passkeys()}>
            {(passkey) => (
              <li class="account-list-row">
                <div class="account-list-copy">
                  <span class="account-list-title">
                    {passkeyLabel(passkey)}
                  </span>
                  <span class="account-muted account-list-meta">
                    {passkey.provider ?? "Passkey"}
                    {" / added "}
                    <AccountTime value={passkey.createdAt} />
                    {passkey.backedUp ? " / synced" : ""}
                  </span>
                </div>
                <Show
                  when={passkeys().length > 1}
                  fallback={
                    <span class="account-muted account-list-meta">
                      Required
                    </span>
                  }
                >
                  <Show
                    when={deleteId() === passkey.id}
                    fallback={
                      <button
                        type="button"
                        class="account-text-button"
                        onClick={() => {
                          setStatus(null);
                          setError(null);
                          setDeleteId(passkey.id);
                        }}
                        disabled={removing()}
                      >
                        Remove
                      </button>
                    }
                  >
                    <span class="account-delete-confirm">
                      <span class="account-muted">Remove this passkey?</span>
                      <button
                        type="button"
                        class="account-text-button account-text-button-danger"
                        onClick={() => removePasskey(passkey.id)}
                        disabled={removing()}
                      >
                        {removing() ? "Removing…" : "Confirm remove"}
                      </button>
                      <button
                        type="button"
                        class="account-text-button"
                        onClick={() => setDeleteId(null)}
                        disabled={removing()}
                      >
                        Cancel
                      </button>
                    </span>
                  </Show>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <form class="account-form" onSubmit={addPasskey}>
        <label class="account-field">
          <span class="auth-label">New passkey name (optional)</span>
          <input
            class="auth-input"
            name="passkeyName"
            type="text"
            autocomplete="off"
            maxlength={120}
            placeholder="Laptop, YubiKey, 1Password"
            disabled={adding()}
          />
        </label>
        <div class="account-form-foot">
          <button
            type="submit"
            class="account-button account-button-primary"
            disabled={adding() || removing()}
            aria-busy={adding() ? "true" : "false"}
          >
            {adding() ? "Waiting for passkey…" : "Add passkey"}
          </button>
        </div>
      </form>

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
