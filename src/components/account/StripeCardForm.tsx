import { Show, createSignal, onSettled } from "solid-js";
import { env } from "virtual:solid-env/client";

import { createPaymentMethodSetup } from "../../lib/account-actions";
import { captureException } from "../../lib/betterstack-client";
import {
  loadStripe,
  type StripeCardElement,
  type StripeInstance,
} from "../../lib/stripe-js";

export default function StripeCardForm(props: {
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}) {
  let cardContainer: HTMLDivElement | undefined;
  let stripe: StripeInstance | undefined;
  let card: StripeCardElement | undefined;

  const [ready, setReady] = createSignal(false);
  const [complete, setComplete] = createSignal(false);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [submitError, setSubmitError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);

  onSettled(() => {
    let cancelled = false;
    const publishableKey = env.VITE_STRIPE_PUBLISHABLE_KEY;
    if (!publishableKey) {
      setLoadError("Card payments are not configured yet.");
      return;
    }

    loadStripe(publishableKey)
      .then((instance) => {
        if (cancelled || !cardContainer) return;
        stripe = instance;
        // Resolve light-dark() tokens through a probe element; raw custom
        // property values are not valid CSS colors for Stripe's iframe.
        const resolveColor = (variable: string, fallback: string): string => {
          const probe = document.createElement("span");
          probe.style.color = `var(${variable})`;
          probe.style.display = "none";
          document.body.append(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value || fallback;
        };
        const foreground = resolveColor("--foreground", "#ffffff");
        const soft = resolveColor("--foreground-soft", "#9c9c9c");
        const errorColor = resolveColor("--auth-error", "#a41d13");
        const fontFamily =
          getComputedStyle(document.body).fontFamily || "monospace";

        const elements = instance.elements();
        card = elements.create("card", {
          hidePostalCode: true,
          style: {
            base: {
              color: foreground,
              fontFamily,
              fontSize: "16px",
              letterSpacing: "0.04em",
              "::placeholder": { color: soft },
            },
            invalid: { color: errorColor },
          },
        });
        card.on("change", (event) => {
          setComplete(Boolean(event.complete));
          setSubmitError(event.error?.message ?? null);
        });
        card.mount(cardContainer);
        setReady(true);
      })
      .catch((error) => {
        if (cancelled) return;
        captureException(error, {
          tags: { area: "account", operation: "stripe.load" },
        });
        setLoadError(
          error instanceof Error
            ? error.message
            : "The card form could not be loaded.",
        );
      });

    return () => {
      cancelled = true;
      card?.destroy();
      card = undefined;
      stripe = undefined;
    };
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving() || !ready() || !stripe || !card) return;
    if (!complete()) {
      setSubmitError("Enter complete card details.");
      return;
    }

    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const name = String(data.get("cardholderName") ?? "").trim();

    setSaving(true);
    setSubmitError(null);
    try {
      const { clientSecret } = await createPaymentMethodSetup("card");
      const result = await stripe.confirmCardSetup(clientSecret, {
        payment_method: {
          card,
          ...(name ? { billing_details: { name } } : {}),
        },
      });
      if (result.error) {
        setSubmitError(result.error.message || "Could not save the card.");
        return;
      }
      if (result.setupIntent?.status !== "succeeded") {
        setSubmitError("Card authentication did not complete. Try again.");
        return;
      }
      await props.onSaved();
    } catch (cause) {
      captureException(cause, {
        tags: { area: "account", operation: "stripe.confirmCardSetup" },
      });
      setSubmitError(
        cause instanceof Error
          ? cause.message
          : "Could not save the card. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      class="account-subform"
      onSubmit={submit}
      aria-label="Add payment method"
    >
      <label class="account-field">
        <span class="auth-label">Name on card (optional)</span>
        <input
          class="auth-input"
          name="cardholderName"
          type="text"
          autocomplete="cc-name"
          disabled={saving()}
        />
      </label>
      <div class="account-field">
        <span class="auth-label">Card details</span>
        <div
          class="account-stripe-card"
          ref={(el) => {
            cardContainer = el;
          }}
        />
      </div>
      <Show when={loadError()}>
        {(message) => (
          <p class="shop-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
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
          disabled={saving() || !ready() || !complete()}
        >
          {saving() ? "Saving card…" : "Save card"}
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
  );
}
