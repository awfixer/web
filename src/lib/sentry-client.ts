// Client-side Sentry, lazy-loaded off the critical path.
//
// The full browser SDK (tracing + session replay) is large and its replay
// snapshot walks the whole DOM. Loading it during hydration turns a fast
// first paint into a long main-thread task, so it is imported on the first
// user interaction (or after a quiet ten-second fallback), while uncaught
// errors and Solid boundary errors in the meantime are queued and flushed
// once Sentry is ready. Errors before load are never dropped.
import { configureClientErrors } from "solid-js";

type SentryModule = typeof import("@sentry/solid/solid2");
type CaptureHint = Parameters<SentryModule["captureException"]>[1];
type SentryUser = Parameters<SentryModule["setUser"]>[0];

export interface SentryClientOptions {
  dsn?: string;
  environment: string;
  release: string;
}

interface PendingCapture {
  error: unknown;
  hint?: CaptureHint;
}

const MAX_PENDING_CAPTURES = 20;
const FALLBACK_DELAY_MS = 10_000;

let sentry: SentryModule | null = null;
let options: SentryClientOptions | null = null;
let loading: Promise<void> | null = null;
let listenersInstalled = false;
let retryListenerInstalled = false;
let pendingUser: SentryUser | undefined;
let userWasSet = false;
const pendingCaptures: PendingCapture[] = [];

function removeEarlyListeners() {
  if (!listenersInstalled) return;
  listenersInstalled = false;
  window.removeEventListener("error", handleWindowError);
  window.removeEventListener("unhandledrejection", handleUnhandledRejection);
}

function handleWindowError(event: ErrorEvent) {
  captureException(
    event.error instanceof Error ? event.error : new Error(event.message),
  );
}

function handleUnhandledRejection(event: PromiseRejectionEvent) {
  captureException(event.reason);
}

function flushPending(client: SentryModule) {
  if (userWasSet) client.setUser(pendingUser ?? null);
  for (const pending of pendingCaptures.splice(0)) {
    client.captureException(pending.error, pending.hint);
  }
}

async function loadSentry(): Promise<void> {
  if (!options?.dsn || sentry) return;
  if (loading) return loading;

  loading = import("@sentry/solid/solid2")
    .then((Sentry) => {
      const current = options;
      if (!current?.dsn) return;
      removeEarlyListeners();
      Sentry.init({
        dsn: current.dsn,
        environment: current.environment,
        release: current.release,
        initialScope: { tags: { surface: "web" } },
        integrations: [
          Sentry.browserTracingIntegration(),
          // Record every session that hits an error; sample normal sessions.
          // Inputs stay masked (emails/passwords), but the page text is visible
          // so an error overlay or broken layout is readable in the replay.
          Sentry.replayIntegration({
            maskAllText: false,
            maskAllInputs: true,
          }),
        ],
        tracesSampleRate: 1.0,
        replaysSessionSampleRate: 0.1,
        replaysOnErrorSampleRate: 1.0,
      });
      sentry = Sentry;
      flushPending(Sentry);
    })
    .catch((error) => {
      // Never let telemetry loading affect the app. The first trigger already
      // removed its listeners, so re-arm one to retry on the next
      // interaction; pending captures stay queued until a load succeeds.
      loading = null;
      console.warn("[sentry] browser SDK failed to load, will retry", error);
      if (typeof window !== "undefined" && !retryListenerInstalled) {
        retryListenerInstalled = true;
        window.addEventListener(
          "pointerdown",
          () => {
            retryListenerInstalled = false;
            void loadSentry();
          },
          { once: true, passive: true },
        );
      }
    });

  return loading;
}

function scheduleAfterIdle(trigger: () => void) {
  const run = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => trigger(), { timeout: 2000 });
    } else {
      window.setTimeout(trigger, 200);
    }
  };
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}

function installTriggers() {
  let triggered = false;
  const trigger = () => {
    if (triggered) return;
    triggered = true;
    for (const event of ["pointerdown", "keydown", "touchstart"] as const) {
      window.removeEventListener(event, trigger, true);
    }
    window.clearTimeout(fallbackTimer);
    scheduleAfterIdle(() => {
      void loadSentry();
    });
  };

  for (const event of ["pointerdown", "keydown", "touchstart"] as const) {
    window.addEventListener(event, trigger, {
      capture: true,
      passive: true,
      once: true,
    });
  }
  const fallbackTimer = window.setTimeout(trigger, FALLBACK_DELAY_MS);
  void fallbackTimer;
}

export function initSentryClient(next: SentryClientOptions): void {
  if (!next.dsn || options) return;
  options = next;

  // Capture Solid <Errored> boundary errors even before the SDK arrives;
  // Sentry's own solidErrorsIntegration takes this hook over on init.
  configureClientErrors({
    onError(error, { ownerPath, boundaryPath }) {
      captureException(error, {
        mechanism: {
          type: "auto.function.solid.error_boundary",
          handled: true,
        },
        captureContext: {
          contexts: {
            solid: {
              owner_path: ownerPath,
              boundary_path: boundaryPath,
            },
          },
        },
      });
    },
  });

  if (typeof window !== "undefined") {
    listenersInstalled = true;
    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    installTriggers();
  }
}

export function captureException(error: unknown, hint?: CaptureHint): void {
  if (sentry) {
    sentry.captureException(error, hint);
    return;
  }
  if (pendingCaptures.length < MAX_PENDING_CAPTURES) {
    pendingCaptures.push({ error, hint });
  }
}

export function setSentryUser(user: SentryUser): void {
  userWasSet = true;
  pendingUser = user;
  sentry?.setUser(user);
}
