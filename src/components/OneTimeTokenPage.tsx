import { Show, createSignal, onSettled } from "solid-js";

import { authClient } from "../lib/auth-client";
import { dashRedirectUrl } from "../lib/hosts";
import { safeRedirectTarget } from "../lib/mfa";
import { captureException } from "../lib/sentry-client";
import { currentHostname } from "../lib/runtime-url";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import authCss from "../styles/auth.css?raw";

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function OneTimeTokenPage(props: {
  token?: string;
  redirect?: string;
}) {
  const [stage, setStage] = createSignal<"verifying" | "error" | "done">(
    "verifying",
  );
  const [error, setError] = createSignal<string | null>(null);

  async function verify(token: string) {
    setStage("verifying");
    setError(null);
    try {
      const result = await authClient.oneTimeToken.verify({ token });
      if (result.error) {
        setError(
          errorText(
            result.error,
            "That one-time link is invalid or has expired.",
          ),
        );
        setStage("error");
        return;
      }
      setStage("done");
      const target =
        safeRedirectTarget(props.redirect) ??
        dashRedirectUrl("/", currentHostname());
      window.location.assign(target);
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "oneTimeTokenVerify" },
      });
      setError(
        errorText(
          cause,
          "Could not verify the one-time link. Check your connection and try again.",
        ),
      );
      setStage("error");
    }
  }

  onSettled(() => {
    const token = props.token;
    if (!token) {
      setError("This sign-in link is missing its token.");
      setStage("error");
      return;
    }
    void verify(token);
  });

  return (
    <main class="auth-page" aria-labelledby="ott-title">
      <RouteStyles id="auth" css={authCss} />
      <div class="auth-panel is-single">
        <section class="auth-pane">
          <div class="auth-form-wrap">
            <p class="auth-kicker caps">One-time sign-in</p>
            <h1 id="ott-title" class="auth-title">
              {stage() === "done" ? "Signed in" : "Verify your link"}
            </h1>
            <Show when={stage() === "verifying"}>
              <p class="auth-hint" role="status">
                Verifying your one-time link…
              </p>
            </Show>
            <Show when={stage() === "done"}>
              <p class="auth-hint" role="status">
                Verified. Redirecting to your account…
              </p>
            </Show>
            <Show when={stage() === "error" && error()}>
              {(message) => (
                <p class="auth-error" role="alert">
                  {message()}
                </p>
              )}
            </Show>
            <p class="auth-switch">
              <AppLink to="/login">Back to sign in</AppLink>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
