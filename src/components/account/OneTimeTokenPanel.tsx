import { Show, createSignal } from "solid-js";

import { authClient } from "../../lib/auth-client";
import { captureException } from "../../lib/sentry-client";
import AccountPanel from "./AccountPanel";

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function OneTimeTokenPanel() {
  const [pending, setPending] = createSignal(false);
  const [link, setLink] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [copied, setCopied] = createSignal(false);

  async function generate() {
    if (pending()) return;
    setPending(true);
    setError(null);
    setCopied(false);
    try {
      const result = await authClient.oneTimeToken.generate();
      if (result.error) {
        setError(
          errorText(result.error, "Could not generate a one-time link."),
        );
        return;
      }
      const token = result.data?.token;
      if (!token) {
        setError("Could not generate a one-time link.");
        return;
      }
      setLink(
        `${window.location.origin}/one-time-token?token=${encodeURIComponent(token)}`,
      );
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "oneTimeTokenGenerate" },
      });
      setError(
        "Could not generate a one-time link. Check your connection and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  async function copy(value: string) {
    try {
      if (!navigator.clipboard) return;
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures; the link remains visible to copy manually.
    }
  }

  return (
    <AccountPanel
      id="account-one-time-token"
      title="One-time sign-in link"
      badge={<span class="account-badge caps">5 min / single use</span>}
    >
      <p class="account-muted">
        Generate a single-use link that signs this account in on another
        device or browser. The link expires in 5 minutes and stops working
        after one use.
      </p>
      <div class="account-form-foot">
        <button
          type="button"
          class="account-button"
          onClick={() => void generate()}
          disabled={pending()}
          aria-busy={pending() ? "true" : "false"}
        >
          {pending() ? "Generating…" : "Generate one-time link"}
        </button>
      </div>
      <Show when={link()}>
        {(value) => (
          <>
            <code class="account-secret">{value()}</code>
            <div class="account-form-foot">
              <button
                type="button"
                class="account-text-button"
                onClick={() => void copy(value())}
              >
                {copied() ? "Copied" : "Copy link"}
              </button>
              <a class="account-link" href={value()}>
                Open link
              </a>
            </div>
          </>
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
