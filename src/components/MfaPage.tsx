import { Show, createSignal, onSettled } from "solid-js";
import { useQuery, useQueryClient } from "@tanstack/solid-query";

import { authClient } from "../lib/auth-client";
import { authRedirectTarget, dashHref, loginHref } from "../lib/hosts";
import { accountQuery } from "../lib/queries";
import { currentHostname } from "../lib/runtime-url";
import { captureException } from "../lib/sentry-client";
import RouteStyles from "../lib/route-styles";
import authCss from "../styles/auth.css?raw";

function authErrorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function MfaPage(props: {
  redirect?: string;
  verified?: string;
  stepup?: string;
}) {
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const [pending, setPending] = createSignal(false);
  const [resending, setResending] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [status, setStatus] = createSignal<string | null>(null);
  const isStepUp = () => props.stepup === "1";

  function isMfaRedirect(target: string): boolean {
    if (target.startsWith("/mfa")) return true;
    try {
      return new URL(target).pathname.startsWith("/mfa");
    } catch {
      return false;
    }
  }

  const target = () => {
    const safe = authRedirectTarget(props.redirect, currentHostname());
    if (safe && !isMfaRedirect(safe)) return safe;
    const path = dashHref("/", currentHostname());
    return typeof window !== "undefined"
      ? new URL(path, window.location.origin).toString()
      : path;
  };

  function resetAccountCache() {
    queryClient.removeQueries({
      queryKey: ["account"],
      predicate: (query) => query.queryKey.length > 1,
    });
  }

  async function refreshAccount() {
    resetAccountCache();
    await queryClient.invalidateQueries({
      queryKey: ["account"],
      exact: true,
    });
    queryClient.removeQueries({ queryKey: ["shop", "cart"] });
  }

  onSettled(() => {
    if (typeof window === "undefined") return;
    if (!account.data) return;
    // Step-up visits start with an already MFA-verified session: wait until
    // the fresh passkey assertion has been recorded before leaving.
    if (isStepUp()) {
      if (account.data.stepUpFresh) window.location.assign(target());
      return;
    }
    if (account.data.mfaVerified) {
      window.location.assign(target());
    }
  });

  async function createPasskey() {
    if (pending()) return;
    setError(null);
    setStatus(null);
    setPending(true);
    try {
      const result = await authClient.passkey.addPasskey({
        createSession: true,
      });
      if (result.error) {
        setError(authErrorText(result.error, "Could not create the passkey."));
        return;
      }
      await refreshAccount();
      window.location.assign(target());
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "mfaCreatePasskey" },
      });
      setError(
        authErrorText(
          cause,
          "Could not create the passkey. Check your connection and try again.",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  async function verifyPasskey() {
    if (pending()) return;
    setError(null);
    setStatus(null);
    setPending(true);
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        setError(authErrorText(result.error, "Passkey verification failed."));
        return;
      }
      await refreshAccount();
      window.location.assign(target());
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "mfaVerifyPasskey" },
      });
      setError(
        authErrorText(
          cause,
          "Passkey verification failed. Try again or use another device.",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  async function resendVerification() {
    if (resending() || !account.data?.email) return;
    setResending(true);
    setError(null);
    setStatus(null);
    const redirect = authRedirectTarget(props.redirect, currentHostname());
    const callbackURL =
      redirect && !isMfaRedirect(redirect)
        ? `/mfa?verified=1&redirect=${encodeURIComponent(redirect)}`
        : "/mfa?verified=1";
    try {
      const result = await authClient.sendVerificationEmail({
        email: account.data.email,
        callbackURL,
      });
      if (result.error) {
        setError(
          authErrorText(
            result.error,
            "Could not send the verification email.",
          ),
        );
        return;
      }
      setStatus("Sent. Check your inbox for a fresh verification link.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "mfaResendVerification" },
      });
      setError(
        "Could not send the verification email. Check your connection and try again.",
      );
    } finally {
      setResending(false);
    }
  }

  async function signOut() {
    if (pending()) return;
    setPending(true);
    try {
      await authClient.signOut();
      queryClient.removeQueries({ queryKey: ["account"] });
      queryClient.setQueryData(accountQuery().queryKey, null);
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      window.location.assign(loginHref(undefined, currentHostname()));
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "mfaSignOut" },
      });
      setError("Could not sign out. Try closing the browser and signing in again.");
      setPending(false);
    }
  }

  return (
    <main class="auth-page" aria-labelledby="mfa-title">
      <RouteStyles id="auth" css={authCss} />
      <div class="auth-panel is-single">
        <section class="auth-pane">
          <div class="auth-form-wrap">
            <Show
              when={account.data}
              fallback={
                <p class="auth-hint" role="status">
                  Loading your account…
                </p>
              }
            >
              {(current) => (
                <>
                  <Show
                    when={current().emailVerified}
                    fallback={
                      <>
                        <p class="auth-kicker caps">Verify your email</p>
                        <h1 id="mfa-title" class="auth-title">
                          Verify your email
                        </h1>
                        <p class="auth-lede">
                          We sent a verification link to{" "}
                          <strong>{current().email}</strong>. Verify it to set
                          up the passkey required for your account.
                        </p>
                        <div class="auth-actions">
                          <button
                            type="button"
                            class="auth-submit"
                            onClick={resendVerification}
                            disabled={resending() || pending()}
                          >
                            {resending()
                              ? "Sending…"
                              : "Resend verification email"}
                          </button>
                        </div>
                      </>
                    }
                  >
                    <Show
                      when={current().passkeys.length > 0}
                      fallback={
                        <>
                          <p class="auth-kicker caps">
                            {props.verified === "1"
                              ? "Email verified"
                              : "Required setup"}
                          </p>
                          <h1 id="mfa-title" class="auth-title">
                            Set up your passkey
                          </h1>
                          <p class="auth-lede">
                            Every acw account needs a passkey. Use Face ID,
                            Touch ID, Windows Hello, a physical security key, or
                            your password manager.
                          </p>
                          <p class="auth-hint">
                            Your passkey is your second factor. You can add
                            more passkeys later from Account settings.
                          </p>
                          <div class="auth-actions">
                            <button
                              type="button"
                              class="auth-submit"
                              onClick={createPasskey}
                              disabled={pending()}
                              aria-busy={pending() ? "true" : "false"}
                            >
                              {pending() ? "Waiting for passkey…" : "Create passkey"}
                            </button>
                          </div>
                        </>
                      }
                    >
                      <p class="auth-kicker caps">
                        {isStepUp() ? "Step-up check" : "Two-factor check"}
                      </p>
                      <h1 id="mfa-title" class="auth-title">
                        {isStepUp()
                          ? "Confirm it's you"
                          : "Verify with your passkey"}
                      </h1>
                      <p class="auth-lede">
                        <Show
                          when={isStepUp()}
                          fallback={
                            <>
                              Use the passkey you registered for{" "}
                              <strong>{current().email}</strong> to finish
                              signing in.
                            </>
                          }
                        >
                          Use your passkey to open the account dashboard. A
                          fresh passkey check is required every 15 minutes.
                        </Show>
                      </p>
                      <div class="auth-actions">
                        <button
                          type="button"
                          class="auth-submit"
                          onClick={verifyPasskey}
                          disabled={pending()}
                          aria-busy={pending() ? "true" : "false"}
                        >
                          {pending() ? "Waiting for passkey…" : "Use passkey"}
                        </button>
                      </div>
                    </Show>
                  </Show>

                  <Show when={error()}>
                    {(message) => (
                      <p class="auth-error" role="alert">
                        {message()}
                      </p>
                    )}
                  </Show>
                  <Show when={status()}>
                    {(message) => (
                      <p class="auth-hint" role="status">
                        {message()}
                      </p>
                    )}
                  </Show>

                  <div class="auth-actions">
                    <button
                      type="button"
                      class="auth-submit auth-submit-secondary"
                      onClick={signOut}
                      disabled={pending()}
                    >
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </Show>
          </div>
        </section>
      </div>
    </main>
  );
}
