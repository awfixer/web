// Client-side Better Stack integration. The inline JavaScript tag in
// Document.tsx creates the `window.betterstack` queue stub before hydration;
// this module buffers caught/uncaught errors until the tag's bundled Sentry
// SDK is available, then flushes them. It also bridges the signed-in account
// into Better Stack's user context.
export interface BetterStackAccount {
  id?: string;
  name?: string;
  email?: string;
}

interface BetterStackSdk {
  captureException?: (error: unknown, hint?: unknown) => void;
}

interface BetterStackGlobal {
  (...args: unknown[]): void;
  Sentry?: BetterStackSdk;
  q?: unknown[][];
  l?: number;
}

declare global {
  interface Window {
    betterstack?: BetterStackGlobal;
  }
}

const MAX_PENDING_CAPTURES = 20;
const READY_POLL_MS = 100;
const READY_MAX_ATTEMPTS = 150;

interface PendingCapture {
  error: Error;
  hint?: unknown;
}

let pending: PendingCapture[] = [];
let earlyListenersInstalled = false;
let readyPoll: number | undefined;

function betterStack(): BetterStackGlobal | undefined {
  return typeof window === "undefined" ? undefined : window.betterstack;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function removeEarlyListeners(): void {
  if (!earlyListenersInstalled || typeof window === "undefined") return;
  earlyListenersInstalled = false;
  window.removeEventListener("error", handleWindowError);
  window.removeEventListener("unhandledrejection", handleUnhandledRejection);
}

function handleWindowError(event: ErrorEvent): void {
  captureException(event.error ?? new Error(event.message));
}

function handleUnhandledRejection(event: PromiseRejectionEvent): void {
  captureException(event.reason);
}

function flushPendingIfReady(): boolean {
  const sdk = betterStack()?.Sentry;
  if (!sdk?.captureException) return false;

  removeEarlyListeners();
  if (readyPoll !== undefined && typeof window !== "undefined") {
    window.clearInterval(readyPoll);
    readyPoll = undefined;
  }
  for (const entry of pending.splice(0)) {
    try {
      if (entry.hint === undefined) sdk.captureException(entry.error);
      else sdk.captureException(entry.error, entry.hint);
    } catch {
      // Never let telemetry break the app.
    }
  }
  return true;
}

function watchUntilReady(): void {
  if (readyPoll !== undefined || typeof window === "undefined") return;
  if (flushPendingIfReady()) return;

  let attempts = 0;
  readyPoll = window.setInterval(() => {
    attempts += 1;
    if (flushPendingIfReady()) return;
    if (attempts >= READY_MAX_ATTEMPTS) {
      window.clearInterval(readyPoll);
      readyPoll = undefined;
    }
  }, READY_POLL_MS);
}

/**
 * Installs early error listeners before hydration. The JS tag itself installs
 * error handlers once loaded; ours are removed as soon as its SDK appears so
 * the same uncaught error is never reported twice.
 */
export function initBetterStackClient(): void {
  if (typeof window === "undefined") return;
  if (!betterStack()) return;
  if (!earlyListenersInstalled) {
    earlyListenersInstalled = true;
    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
  }
  watchUntilReady();
}

export function captureException(error: unknown, hint?: unknown): void {
  const client = betterStack();
  if (!client) return;
  const sdk = client.Sentry;
  if (sdk?.captureException) {
    try {
      const normalized = normalizeError(error);
      if (hint === undefined) sdk.captureException(normalized);
      else sdk.captureException(normalized, hint);
    } catch {
      // Never let telemetry break the app.
    }
    return;
  }

  if (pending.length < MAX_PENDING_CAPTURES) {
    pending.push({ error: normalizeError(error), hint });
  }
  watchUntilReady();
}

export function setBetterStackUser(user: BetterStackAccount | null): void {
  const client = betterStack();
  if (!client) return;
  client(
    "user",
    user
      ? {
          ...(user.id ? { id: user.id } : {}),
          ...(user.email ? { email: user.email } : {}),
          ...(user.name ? { username: user.name } : {}),
        }
      : null,
  );
}
