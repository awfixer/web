import { Show, createSignal, onCleanup } from "solid-js";
import { env } from "virtual:solid-env/client";

import { createPaymentMethodSetup } from "../../lib/account-actions";
import { dashRedirectUrl } from "../../lib/hosts";
import { currentHostname } from "../../lib/runtime-url";
import { captureException } from "../../lib/betterstack-client";
import {
  loadStripe,
  type StripeCashAppNextAction,
  type StripeInstance,
  type StripeSetupIntentResult,
} from "../../lib/stripe-js";

const POLL_INTERVAL_MS = 2_000;

function cashAppAction(
  result: StripeSetupIntentResult,
): StripeCashAppNextAction | null {
  const next = result.setupIntent?.next_action;
  if (next?.type !== "cashapp_handle_redirect_or_display_qr_code") return null;
  return next.cashapp_handle_redirect_or_display_qr_code ?? null;
}

function qrImage(action: StripeCashAppNextAction | null): string | null {
  return (
    action?.qr_code?.image_url_png ?? action?.qr_code?.image_url_svg ?? null
  );
}

export default function StripeCashAppForm(props: {
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}) {
  let stripeInstance: StripeInstance | undefined;
  let clientSecret = "";
  let pollTimer: number | undefined;
  let pollGeneration = 0;
  let disposed = false;

  const [saving, setSaving] = createSignal(false);
  const [checking, setChecking] = createSignal(false);
  const [authorizing, setAuthorizing] = createSignal(false);
  const [nextAction, setNextAction] =
    createSignal<StripeCashAppNextAction | null>(null);
  const [submitError, setSubmitError] = createSignal<string | null>(null);

  function stopPolling() {
    pollGeneration += 1;
    if (pollTimer !== undefined) {
      window.clearTimeout(pollTimer);
      pollTimer = undefined;
    }
  }

  function schedulePoll(generation: number) {
    if (disposed || generation !== pollGeneration) return;
    pollTimer = window.setTimeout(() => {
      void pollOnce(generation);
    }, POLL_INTERVAL_MS);
  }

  function startPolling() {
    stopPolling();
    schedulePoll(pollGeneration);
  }

  async function pollOnce(generation: number) {
    if (disposed || generation !== pollGeneration || !stripeInstance) return;
    try {
      const result = await stripeInstance.retrieveSetupIntent(clientSecret);
      if (disposed || generation !== pollGeneration) return;
      if (result.error) {
        stopPolling();
        setSubmitError(
          result.error.message || "Could not check Cash App authorization.",
        );
        setAuthorizing(false);
        return;
      }
      const status = result.setupIntent?.status;
      if (status === "succeeded") {
        stopPolling();
        await props.onSaved();
        return;
      }
      if (
        status === "canceled" ||
        status === "requires_payment_method" ||
        status === "requires_confirmation"
      ) {
        stopPolling();
        setNextAction(null);
        setAuthorizing(false);
        setSubmitError("Cash App authorization did not complete. Try again.");
        return;
      }
      const action = cashAppAction(result);
      if (action) {
        setNextAction((current) => {
          if (
            current &&
            current.mobile_auth_url === action.mobile_auth_url &&
            current.qr_code?.image_url_png === action.qr_code?.image_url_png &&
            current.qr_code?.image_url_svg === action.qr_code?.image_url_svg
          ) {
            return current;
          }
          return action;
        });
      }
      schedulePoll(generation);
    } catch (cause) {
      if (disposed || generation !== pollGeneration) return;
      stopPolling();
      setNextAction(null);
      setAuthorizing(false);
      captureException(cause, {
        tags: { area: "account", operation: "stripe.retrieveSetupIntent" },
      });
      setSubmitError(
        cause instanceof Error
          ? cause.message
          : "Could not check Cash App authorization. Try again.",
      );
    }
  }

  onCleanup(() => {
    disposed = true;
    stopPolling();
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving()) return;
    const publishableKey = env.VITE_STRIPE_PUBLISHABLE_KEY;
    if (!publishableKey) {
      setSubmitError("Cash App Pay is not available yet.");
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      const stripe = await loadStripe(publishableKey);
      stripeInstance = stripe;
      const setup = await createPaymentMethodSetup("cashapp");
      clientSecret = setup.clientSecret;
      const returnUrl = new URL(
        `${dashRedirectUrl("/shop", currentHostname())}?payment_setup=cashapp`,
        window.location.origin,
      ).toString();
      const result = await stripe.confirmCashappSetup(
        clientSecret,
        {
          payment_method: { type: "cashapp" },
          return_url: returnUrl,
        },
        { handleActions: false },
      );
      if (result.error) {
        setSubmitError(result.error.message || "Could not save Cash App Pay.");
        return;
      }
      if (result.setupIntent?.status === "succeeded") {
        await props.onSaved();
        return;
      }
      const action = cashAppAction(result);
      if (!action || (!action.mobile_auth_url && !qrImage(action))) {
        setSubmitError("Cash App authorization did not complete. Try again.");
        return;
      }
      setNextAction(action);
      setAuthorizing(true);
      startPolling();
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "stripe.confirmCashappSetup" },
      });
      setSubmitError(
        cause instanceof Error
          ? cause.message
          : "Could not save Cash App Pay. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function refreshAction() {
    if (checking() || !stripeInstance) return;
    setChecking(true);
    setSubmitError(null);
    try {
      const result = await stripeInstance.retrieveSetupIntent(clientSecret);
      if (disposed) return;
      if (result.error) {
        setSubmitError(
          result.error.message || "Could not refresh Cash App authorization.",
        );
        return;
      }
      if (result.setupIntent?.status === "succeeded") {
        stopPolling();
        await props.onSaved();
        return;
      }
      const action = cashAppAction(result);
      if (!action || (!action.mobile_auth_url && !qrImage(action))) {
        stopPolling();
        setNextAction(null);
        setAuthorizing(false);
        setSubmitError("Cash App authorization did not complete. Try again.");
        return;
      }
      setNextAction(action);
      startPolling();
    } catch (cause) {
      if (disposed) return;
      captureException(cause, {
        tags: { area: "account", operation: "stripe.retrieveSetupIntent" },
      });
      setSubmitError(
        cause instanceof Error
          ? cause.message
          : "Could not refresh Cash App authorization. Try again.",
      );
    } finally {
      if (!disposed) setChecking(false);
    }
  }

  function resetAuthorization() {
    stopPolling();
    setNextAction(null);
    setAuthorizing(false);
    setSubmitError(null);
  }

  return (
    <Show
      when={authorizing()}
      fallback={
        <form
          class="account-subform"
          onSubmit={submit}
          aria-label="Add Cash App Pay"
          aria-busy={saving() ? "true" : "false"}
        >
          <p class="account-muted">
            Save your Cash App account for future purchases. On desktop, scan
            the QR code with Cash App; on mobile, open Cash App to authorize.
          </p>
          <p class="account-consent">
            By continuing, you authorize acw to debit your Cash App account for
            this payment and future payments in accordance with{" "}
            <a class="account-link" href="/legal">
              acw&apos;s terms
            </a>
            , until this authorization is revoked. You can change this anytime
            in your Cash App Settings.
          </p>
          <Show when={submitError()}>
            {(message) => (
              <p class="shop-error" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <div class="account-form-foot">
            <button
              type="submit"
              class="account-button account-button-primary"
              disabled={saving()}
            >
              {saving() ? "Waiting for Cash App…" : "Continue with Cash App"}
            </button>
            <button
              type="button"
              class="account-button"
              onClick={() => props.onCancel()}
              disabled={saving()}
            >
              Cancel
            </button>
          </div>
        </form>
      }
    >
      <div class="account-subform" aria-busy={checking() ? "true" : "false"}>
        <p class="account-muted" role="status">
          Approve the request in Cash App. This page updates automatically once
          it succeeds.
        </p>
        <Show when={nextAction()}>
          {(action) => (
            <div class="account-cashapp-auth">
              <Show when={action().mobile_auth_url}>
                {(url) => (
                  <a
                    class="account-button account-button-primary"
                    href={url()}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open Cash App
                    <span class="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </Show>
              <Show when={qrImage(action())}>
                {(src) => (
                  <figure class="account-cashapp-qr">
                    <img
                      src={src()}
                      alt="Cash App Pay QR code"
                      width="200"
                      height="200"
                      decoding="async"
                    />
                    <figcaption class="account-muted">
                      Or scan this code with Cash App on another device.
                    </figcaption>
                  </figure>
                )}
              </Show>
            </div>
          )}
        </Show>
        <Show when={submitError()}>
          {(message) => (
            <p class="shop-error" role="alert">
              {message()}
            </p>
          )}
        </Show>
        <p class="account-muted">
          If Cash App shows an error, close Cash App, come back here, and get a
          new code or try again.
        </p>
        <div class="account-form-foot">
          <button
            type="button"
            class="account-button"
            onClick={() => void refreshAction()}
            disabled={checking()}
          >
            {checking() ? "Refreshing…" : "Get a new code"}
          </button>
          <button
            type="button"
            class="account-button"
            onClick={resetAuthorization}
            disabled={checking()}
          >
            Cancel
          </button>
        </div>
      </div>
    </Show>
  );
}
