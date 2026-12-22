export interface StripeChangeEvent {
  complete?: boolean;
  error?: { message?: string } | null;
}

export interface StripeCardElement {
  mount(container: HTMLElement): void;
  destroy(): void;
  on(event: "change", handler: (event: StripeChangeEvent) => void): void;
}

export interface StripeElements {
  create(
    type: "card",
    options?: Record<string, unknown>,
  ): StripeCardElement;
}

export interface StripeCashAppNextAction {
  mobile_auth_url?: string;
  hosted_instructions_url?: string;
  qr_code?: {
    image_url_png?: string;
    image_url_svg?: string;
    expires_at?: number;
  };
}

export interface StripeSetupIntentResult {
  setupIntent?: {
    status: string;
    id?: string;
    next_action?: {
      type?: string;
      cashapp_handle_redirect_or_display_qr_code?: StripeCashAppNextAction;
    } | null;
  };
  error?: { message?: string };
}

export interface StripeInstance {
  elements(options?: Record<string, unknown>): StripeElements;
  confirmCardSetup(
    clientSecret: string,
    data: {
      payment_method: {
        card: StripeCardElement;
        billing_details?: { name?: string };
      };
    },
  ): Promise<StripeSetupIntentResult>;
  confirmCashappSetup(
    clientSecret: string,
    data: {
      payment_method: { type: "cashapp" };
      return_url: string;
    },
    options?: { handleActions?: boolean },
  ): Promise<StripeSetupIntentResult>;
  retrieveSetupIntent(clientSecret: string): Promise<StripeSetupIntentResult>;
}

type StripeFactory = (
  publishableKey: string,
  options?: Record<string, unknown>,
) => StripeInstance;

declare global {
  interface Window {
    Stripe?: StripeFactory;
  }
}

let stripeScriptPromise: Promise<void> | undefined;

export function loadStripe(publishableKey: string): Promise<StripeInstance> {
  if (!publishableKey) {
    return Promise.reject(new Error("Stripe is not configured yet."));
  }
  if (window.Stripe) {
    return Promise.resolve(window.Stripe(publishableKey));
  }

  if (!stripeScriptPromise) {
    stripeScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        "script[data-stripe]",
      );
      const script = existing ?? document.createElement("script");
      const cleanup = () => {
        script.removeEventListener("load", onLoad);
        script.removeEventListener("error", onError);
      };
      const fail = (message: string) => {
        cleanup();
        stripeScriptPromise = undefined;
        script.remove();
        reject(new Error(message));
      };
      const onLoad = () => {
        if (window.Stripe) {
          cleanup();
          resolve();
        } else {
          fail("Stripe.js did not initialize.");
        }
      };
      const onError = () => fail("Stripe.js failed to load.");

      script.addEventListener("load", onLoad, { once: true });
      script.addEventListener("error", onError, { once: true });

      if (!existing) {
        script.src = "https://js.stripe.com/v3";
        script.async = true;
        script.dataset.stripe = "true";
        document.head.append(script);
      }
    });
  }

  return stripeScriptPromise.then(() => {
    if (!window.Stripe) throw new Error("Stripe.js did not initialize.");
    return window.Stripe(publishableKey);
  });
}
