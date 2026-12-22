import { For, Show, createSignal, onSettled } from "solid-js";

import { authClient } from "../../lib/auth-client";
import { captureException } from "../../lib/sentry-client";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

interface ApiKeyRow {
  id: string;
  name: string | null;
  start: string | null;
  prefix: string | null;
  enabled: boolean;
  createdAt: string | Date;
  lastRequest?: string | Date | null;
  expiresAt?: string | Date | null;
}

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function DeveloperPanel() {
  const [keys, setKeys] = createSignal<ApiKeyRow[]>([]);
  const [loadingKeys, setLoadingKeys] = createSignal(true);
  const [keysError, setKeysError] = createSignal<string | null>(null);
  const [keysStatus, setKeysStatus] = createSignal<string | null>(null);
  const [creating, setCreating] = createSignal(false);
  const [createdKey, setCreatedKey] = createSignal<string | null>(null);
  const [revokeId, setRevokeId] = createSignal<string | null>(null);
  const [revoking, setRevoking] = createSignal(false);
  const [copied, setCopied] = createSignal<string | null>(null);
  const [jwt, setJwt] = createSignal<string | null>(null);
  const [jwtPending, setJwtPending] = createSignal(false);
  const [jwtError, setJwtError] = createSignal<string | null>(null);

  async function loadKeys() {
    setLoadingKeys(true);
    setKeysError(null);
    try {
      const result = await authClient.apiKey.list({
        query: { limit: 50, sortBy: "createdAt", sortDirection: "desc" },
      });
      if (result.error) {
        setKeysError(errorText(result.error, "Could not load API keys."));
        return;
      }
      setKeys(
        (result.data?.apiKeys ?? []).map((key) => ({
          id: key.id,
          name: key.name ?? null,
          start: key.start ?? null,
          prefix: key.prefix ?? null,
          enabled: Boolean(key.enabled),
          createdAt: key.createdAt,
          lastRequest: key.lastRequest ?? null,
          expiresAt: key.expiresAt ?? null,
        })),
      );
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "apiKeyList" },
      });
      setKeysError(
        "Could not load API keys. Check your connection and try again.",
      );
    } finally {
      setLoadingKeys(false);
    }
  }

  async function createKey(event: SubmitEvent) {
    event.preventDefault();
    if (creating()) return;
    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const name = String(data.get("keyName") ?? "").trim();
    const expiry = String(data.get("keyExpiry") ?? "90");
    const expiresIn =
      expiry === "never" ? undefined : Number(expiry) * 24 * 60 * 60;
    if (!name) {
      setKeysError("Name the key so you can recognize it later.");
      return;
    }
    setKeysError(null);
    setKeysStatus(null);
    setCreatedKey(null);
    setCreating(true);
    try {
      const result = await authClient.apiKey.create({
        name,
        ...(expiresIn ? { expiresIn } : {}),
      });
      if (result.error) {
        setKeysError(errorText(result.error, "Could not create the API key."));
        return;
      }
      setCreatedKey(result.data?.key ?? null);
      form.reset();
      await loadKeys();
      setKeysStatus("API key created.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "apiKeyCreate" },
      });
      setKeysError(
        errorText(
          cause,
          "Could not create the API key. Check your connection and try again.",
        ),
      );
    } finally {
      setCreating(false);
    }
  }

  async function revokeKey(keyId: string) {
    if (revoking()) return;
    setKeysError(null);
    setKeysStatus(null);
    setRevoking(true);
    try {
      const result = await authClient.apiKey.delete({ keyId });
      if (result.error) {
        setKeysError(errorText(result.error, "Could not revoke the API key."));
        return;
      }
      setRevokeId(null);
      await loadKeys();
      setKeysStatus("API key revoked.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "apiKeyRevoke" },
      });
      setKeysError(
        "Could not revoke the API key. Check your connection and try again.",
      );
    } finally {
      setRevoking(false);
    }
  }

  async function issueJwt() {
    if (jwtPending()) return;
    setJwtError(null);
    setJwtPending(true);
    try {
      const result = await authClient.token();
      if (result.error) {
        setJwtError(errorText(result.error, "Could not issue a JWT."));
        return;
      }
      setJwt(result.data?.token ?? null);
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "jwtIssue" },
      });
      setJwtError(
        "Could not issue a JWT. Check your connection and try again.",
      );
    } finally {
      setJwtPending(false);
    }
  }

  async function copy(value: string, label: string) {
    if (await copyText(value)) {
      setCopied(label);
      window.setTimeout(() => {
        setCopied((current) => (current === label ? null : current));
      }, 2000);
    }
  }

  onSettled(() => {
    void loadKeys();
  });

  return (
    <AccountPanel
      id="account-developer"
      title="Developer access"
      wide
      badge={<span class="account-badge caps">API keys / JWT</span>}
    >
      <p class="account-muted">
        Create scoped keys for scripts, CLIs, or integrations. Keys are stored
        hashed and can be revoked at any time.
      </p>

      <Show when={createdKey()}>
        {(key) => (
          <div class="account-notice" role="status">
            <div>
              <p class="account-notice-title">Copy this key now</p>
              <p class="account-notice-copy">
                It will not be shown again. Use it as the{" "}
                <code>x-api-key</code> header in integrations that verify acw
                API keys.
              </p>
            </div>
            <code class="account-secret">{key()}</code>
            <button
              type="button"
              class="account-button"
              onClick={() => void copy(key(), "new-key")}
            >
              {copied() === "new-key" ? "Copied" : "Copy key"}
            </button>
          </div>
        )}
      </Show>

      <Show
        when={!loadingKeys()}
        fallback={
          <p class="account-muted" role="status">
            Loading API keys…
          </p>
        }
      >
        <Show
          when={keys().length > 0}
          fallback={<p class="account-muted">No API keys yet.</p>}
        >
          <ul class="account-list">
            <For each={keys()}>
              {(key) => (
                <li class="account-list-row">
                  <div class="account-list-copy">
                    <span class="account-list-title">
                      {key.name?.trim() || "API key"}
                    </span>
                    <span class="account-muted account-list-meta">
                      {key.start ?? key.prefix ?? "key"} / created{" "}
                      <AccountTime value={key.createdAt} />
                      {key.expiresAt ? (
                        <>
                          {" / expires "}
                          <AccountTime value={key.expiresAt} />
                        </>
                      ) : (
                        " / no expiry"
                      )}
                      {key.lastRequest ? (
                        <>
                          {" / last used "}
                          <AccountTime value={key.lastRequest} />
                        </>
                      ) : (
                        " / never used"
                      )}
                    </span>
                  </div>
                  <Show
                    when={revokeId() === key.id}
                    fallback={
                      <button
                        type="button"
                        class="account-text-button"
                        aria-label={`Revoke ${key.name?.trim() || "API key"}`}
                        onClick={() => {
                          setKeysError(null);
                          setKeysStatus(null);
                          setRevokeId(key.id);
                        }}
                        disabled={revoking()}
                      >
                        Revoke
                      </button>
                    }
                  >
                    <span class="account-delete-confirm">
                      <span class="account-muted">Revoke this key?</span>
                      <button
                        type="button"
                        class="account-text-button account-text-button-danger"
                        onClick={() => void revokeKey(key.id)}
                        disabled={revoking()}
                      >
                        {revoking() ? "Revoking…" : "Confirm revoke"}
                      </button>
                      <button
                        type="button"
                        class="account-text-button"
                        onClick={() => setRevokeId(null)}
                        disabled={revoking()}
                      >
                        Cancel
                      </button>
                    </span>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <form class="account-form" onSubmit={createKey}>
        <div class="account-form-grid">
          <label class="account-field">
            <span class="auth-label">Key name</span>
            <input
              class="auth-input"
              name="keyName"
              type="text"
              autocomplete="off"
              maxlength={32}
              placeholder="CLI, backup script"
              required
              disabled={creating()}
            />
          </label>
          <label class="account-field">
            <span class="auth-label">Expiry</span>
            <select class="auth-input" name="keyExpiry" disabled={creating()}>
              <option value="30">30 days</option>
              <option value="90" selected>
                90 days
              </option>
              <option value="365">1 year</option>
              <option value="never">Never</option>
            </select>
          </label>
        </div>
        <div class="account-form-foot">
          <button
            type="submit"
            class="account-button account-button-primary"
            disabled={creating() || revoking()}
            aria-busy={creating() ? "true" : "false"}
          >
            {creating() ? "Creating…" : "Create API key"}
          </button>
        </div>
      </form>

      <Show when={keysStatus()}>
        {(message) => (
          <p class="account-muted" role="status">
            {message()}
          </p>
        )}
      </Show>
      <Show when={keysError()}>
        {(message) => (
          <p class="shop-error" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <section class="account-subpanel" aria-labelledby="account-jwt">
        <h4 id="account-jwt" class="account-subhead">
          JWT
        </h4>
        <p class="account-muted">
          Issue a short-lived JWT (15 minutes) for another acw service. Verify
          tokens with the JWKS at{" "}
          <a class="account-link" href="/api/auth/jwks">
            /api/auth/jwks
          </a>
          .
        </p>
        <div class="account-form-foot">
          <button
            type="button"
            class="account-button"
            onClick={() => void issueJwt()}
            disabled={jwtPending()}
            aria-busy={jwtPending() ? "true" : "false"}
          >
            {jwtPending() ? "Issuing…" : "Issue JWT"}
          </button>
          <Show when={jwt()}>
            {(token) => (
              <button
                type="button"
                class="account-text-button"
                onClick={() => void copy(token(), "jwt")}
              >
                {copied() === "jwt" ? "Copied" : "Copy JWT"}
              </button>
            )}
          </Show>
        </div>
        <Show when={jwt()}>
          {(token) => <code class="account-secret">{token()}</code>}
        </Show>
        <Show when={jwtError()}>
          {(message) => (
            <p class="shop-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
      </section>
    </AccountPanel>
  );
}
