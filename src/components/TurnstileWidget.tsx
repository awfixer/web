import { Show, createEffect, createSignal, onSettled } from "solid-js";
import { env } from "virtual:solid-env/client";

import { captureException } from "../lib/betterstack-client";

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  size?: "normal" | "compact" | "flexible";
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  "timeout-callback"?: () => void;
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<void> | undefined;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();

  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        "script[data-turnstile]",
      );
      const script = existing ?? document.createElement("script");
      const onLoad = () => {
        if (window.turnstile) resolve();
        else reject(new Error("Turnstile did not initialize"));
      };
      const onError = () => {
        turnstileScriptPromise = undefined;
        reject(new Error("Turnstile failed to load"));
      };

      script.addEventListener("load", onLoad, { once: true });
      script.addEventListener("error", onError, { once: true });

      if (!existing) {
        script.src =
          "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.turnstile = "true";
        document.head.append(script);
      }
    });
  }

  return turnstileScriptPromise;
}

// The Turnstile script is a sizeable third-party bundle that isn't needed
// until someone actually interacts with the auth form. Load it on the first
// focus/pointer/touch in the form (or after a quiet fallback), and hold a
// direct submit until the token arrives so a fast click never fails.
const FALLBACK_LOAD_MS = 10_000;

export default function TurnstileWidget(props: {
  action: string;
  resetKey: number;
  onToken: (token: string | null) => void;
  onUnavailable?: (unavailable: boolean) => void;
}) {
  let container: HTMLDivElement | undefined;
  let widgetId: string | undefined;
  const [loadError, setLoadError] = createSignal(false);

  onSettled(() => {
    let cancelled = false;
    let started = false;
    let hasToken = false;
    let pendingSubmit = false;
    let renderedTheme: "light" | "dark" | null = null;
    const form = container?.closest("form") ?? null;

    function handleToken(token: string | null) {
      hasToken = Boolean(token);
      props.onToken(token);
    }

    function currentTheme(): "light" | "dark" {
      return document.documentElement.classList.contains("light-mode")
        ? "light"
        : "dark";
    }

    function renderWidget() {
      if (cancelled || !container || !window.turnstile) return;
      // Removing and re-rendering on a theme change loses the solved check —
      // acceptable for a rare toggle, and the alternative (an inverted-theme
      // iframe) is a contrast bug.
      renderedTheme = currentTheme();
      widgetId = window.turnstile.render(container, {
        sitekey: env.VITE_TURNSTILE_SITE_KEY,
        action: props.action,
        theme: renderedTheme,
        size: "flexible",
        callback: (token) => {
          handleToken(token);
          if (pendingSubmit && form) {
            pendingSubmit = false;
            form.requestSubmit();
          }
        },
        "expired-callback": () => handleToken(null),
        "error-callback": () => handleToken(null),
        "timeout-callback": () => handleToken(null),
      });
    }

    function start() {
      if (started || cancelled || !container) return;
      started = true;
      cleanupTriggers();
      loadTurnstileScript()
        .then(() => {
          if (cancelled) return;
          renderWidget();
        })
        .catch((error) => {
          if (cancelled) return;
          captureException(error, {
            tags: { area: "auth", operation: "turnstile.load" },
          });
          setLoadError(true);
          props.onUnavailable?.(true);
          handleToken(null);
          pendingSubmit = false;
        });
    }

    // Track the theme by observing the class the toggle sets; the widget is
    // captured once at render time, so it must re-render to follow.
    const themeObserver = new MutationObserver(() => {
      if (cancelled || !started || loadError()) return;
      if (renderedTheme && renderedTheme !== currentTheme()) {
        if (widgetId && window.turnstile) {
          window.turnstile.remove(widgetId);
          widgetId = undefined;
        }
        handleToken(null);
        renderWidget();
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    function onFormActivity() {
      start();
    }

    function onSubmit(event: SubmitEvent) {
      if (hasToken || loadError()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pendingSubmit = true;
      start();
    }

    function cleanupTriggers() {
      window.clearTimeout(fallbackTimer);
      if (!form) return;
      form.removeEventListener("focusin", onFormActivity);
      form.removeEventListener("pointerdown", onFormActivity);
      form.removeEventListener("touchstart", onFormActivity);
      form.removeEventListener("input", onFormActivity);
      form.removeEventListener("submit", onSubmit, true);
    }

    const fallbackTimer = window.setTimeout(start, FALLBACK_LOAD_MS);
    if (form) {
      form.addEventListener("focusin", onFormActivity, { passive: true });
      form.addEventListener("pointerdown", onFormActivity, { passive: true });
      form.addEventListener("touchstart", onFormActivity, { passive: true });
      form.addEventListener("input", onFormActivity, { passive: true });
      form.addEventListener("submit", onSubmit, true);
    }

    return () => {
      cancelled = true;
      themeObserver.disconnect();
      cleanupTriggers();
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
      widgetId = undefined;
    };
  });

  createEffect(
    () => props.resetKey,
    () => {
      if (widgetId && window.turnstile) {
        window.turnstile.reset(widgetId);
        props.onToken(null);
      }
    },
    { defer: true },
  );

  return (
    <div class="auth-turnstile">
      <div
        ref={(el) => {
          container = el;
        }}
      />
      <Show when={loadError()}>
        <p class="auth-error" role="alert">
          Verification could not load. Refresh and try again.
        </p>
      </Show>
    </div>
  );
}
