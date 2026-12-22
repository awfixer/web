import { Show, createSignal, onSettled } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import { authClient } from "../lib/auth-client";
import { dashRedirectUrl } from "../lib/hosts";
import { accountQuery } from "../lib/queries";
import { currentHostname } from "../lib/runtime-url";
import { captureException } from "../lib/sentry-client";
import RouteStyles from "../lib/route-styles";
import authCss from "../styles/auth.css?raw";

type Stage = "idle" | "loading" | "ready" | "submitting" | "approved" | "denied";

interface DeviceRequestDetails {
  user_code: string;
  status: string;
  client_id?: string;
  scope?: string;
}

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

export default function DevicePage(props: { initialCode?: string }) {
  const account = useQuery(accountQuery);
  const [code, setCode] = createSignal(props.initialCode ?? "");
  const [stage, setStage] = createSignal<Stage>("idle");
  const [details, setDetails] = createSignal<DeviceRequestDetails | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  async function lookupCode(raw?: string) {
    const normalized = normalizeCode(raw ?? code());
    if (!normalized) {
      setError("Enter the code shown on the device.");
      return;
    }
    setError(null);
    setDetails(null);
    setStage("loading");
    try {
      const result = await authClient.device({
        query: { user_code: normalized },
      });
      if (result.error) {
        setError(
          errorText(result.error, "That device code is invalid or expired."),
        );
        setStage("idle");
        return;
      }
      const data = result.data as DeviceRequestDetails;
      setCode(data.user_code);
      setDetails(data);
      if (data.status === "approved") setStage("approved");
      else if (data.status === "denied") setStage("denied");
      else setStage("ready");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "deviceLookup" },
      });
      setError(
        errorText(
          cause,
          "Could not check that device code. Check your connection and try again.",
        ),
      );
      setStage("idle");
    }
  }

  async function decide(approve: boolean) {
    const normalized = normalizeCode(code());
    if (!normalized) return;
    setError(null);
    setStage("submitting");
    try {
      const result = approve
        ? await authClient.device.approve({ userCode: normalized })
        : await authClient.device.deny({ userCode: normalized });
      if (result.error) {
        setError(
          errorText(
            result.error,
            approve
              ? "Could not approve that device."
              : "Could not deny that device.",
          ),
        );
        setStage("ready");
        return;
      }
      setStage(approve ? "approved" : "denied");
      setDetails((current) =>
        current
          ? { ...current, status: approve ? "approved" : "denied" }
          : current,
      );
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "deviceDecision" },
      });
      setError(
        errorText(
          cause,
          "Could not update the device request. Check your connection and try again.",
        ),
      );
      setStage("ready");
    }
  }

  onSettled(() => {
    if (props.initialCode) void lookupCode(props.initialCode);
  });

  const signedInAs = () => account.data?.email ?? "your account";

  return (
    <main class="auth-page" aria-labelledby="device-title">
      <RouteStyles id="auth" css={authCss} />
      <div class="auth-panel is-single">
        <section class="auth-pane">
          <div class="auth-form-wrap">
            <p class="auth-kicker caps">Device authorization</p>
            <h1 id="device-title" class="auth-title">
              Authorize a device
            </h1>
            <p class="auth-lede">
              Enter the code shown by the CLI or app you are signing in to.
              You are authorizing it as <strong>{signedInAs()}</strong>.
            </p>

            <form
              class="auth-form"
              onSubmit={(event) => {
                event.preventDefault();
                void lookupCode();
              }}
            >
              <div class="auth-field">
                <label class="auth-label" for="device-code">
                  Device code
                </label>
                <input
                  class="auth-input auth-code-input"
                  id="device-code"
                  name="user_code"
                  type="text"
                  autocomplete="off"
                  autocapitalize="characters"
                  autocorrect="off"
                  spellcheck="false"
                  placeholder="ABCD-EFGH"
                  value={code()}
                  maxlength={64}
                  required
                  disabled={stage() === "loading" || stage() === "submitting"}
                  onInput={(event) => setCode(event.currentTarget.value)}
                />
              </div>
              <button
                class="auth-submit"
                type="submit"
                disabled={
                  stage() === "loading" ||
                  stage() === "submitting" ||
                  !code().trim()
                }
                aria-busy={stage() === "loading" ? "true" : "false"}
              >
                {stage() === "loading" ? "Checking code…" : "Check code"}
              </button>
            </form>

            <Show when={details()}>
              {(request) => (
                <section
                  class="auth-device-details"
                  aria-labelledby="device-details-title"
                >
                  <h2 id="device-details-title" class="auth-label">
                    Request details
                  </h2>
                  <dl class="auth-device-list">
                    <div>
                      <dt class="caps">Code</dt>
                      <dd>{request().user_code}</dd>
                    </div>
                    <div>
                      <dt class="caps">Client</dt>
                      <dd>{request().client_id ?? "Unknown client"}</dd>
                    </div>
                    <Show when={request().scope}>
                      {(scope) => (
                        <div>
                          <dt class="caps">Scope</dt>
                          <dd>{scope()}</dd>
                        </div>
                      )}
                    </Show>
                    <div>
                      <dt class="caps">Status</dt>
                      <dd>{request().status}</dd>
                    </div>
                  </dl>

                  <p class="auth-hint auth-device-warning">
                    Only approve this if you started signing in on a device you
                    control. Never approve a code someone sent you — that would
                    give them access to your account.
                  </p>

                  <Show
                    when={stage() === "ready" || stage() === "submitting"}
                    fallback={
                      <p class="auth-hint" role="status">
                        {stage() === "approved"
                          ? "Approved. You can return to the device."
                          : stage() === "denied"
                            ? "Denied. The device will not be signed in."
                            : "This request has already been processed."}
                      </p>
                    }
                  >
                    <div class="auth-actions">
                      <button
                        type="button"
                        class="auth-submit"
                        onClick={() => void decide(true)}
                        disabled={stage() === "submitting"}
                        aria-busy={stage() === "submitting" ? "true" : "false"}
                      >
                        {stage() === "submitting"
                          ? "Submitting…"
                          : "Approve device"}
                      </button>
                      <button
                        type="button"
                        class="auth-submit auth-submit-secondary"
                        onClick={() => void decide(false)}
                        disabled={stage() === "submitting"}
                      >
                        Deny
                      </button>
                    </div>
                  </Show>
                </section>
              )}
            </Show>

            <Show when={error()}>
              {(message) => (
                <p class="auth-error" role="alert">
                  {message()}
                </p>
              )}
            </Show>

            <p class="auth-switch">
              <a href={dashRedirectUrl("/", currentHostname())}>
                Back to dashboard
              </a>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
