import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureException,
  initBetterStackClient,
  setBetterStackUser,
} from "./betterstack-client";

type BetterStackMock = ReturnType<typeof createBetterStackMock>;

function createBetterStackMock() {
  const calls: unknown[][] = [];
  const fn = ((...args: unknown[]) => {
    calls.push(args);
  }) as ((...args: unknown[]) => void) & {
    Sentry?: { captureException: ReturnType<typeof vi.fn> };
  };
  return { fn, calls };
}

let mock: BetterStackMock;

beforeEach(() => {
  mock = createBetterStackMock();
  window.betterstack = mock.fn as unknown as typeof window.betterstack;
});

afterEach(() => {
  vi.useRealTimers();
  delete window.betterstack;
});

describe("Better Stack browser client", () => {
  it("identifies users through the Better Stack tag queue", () => {
    setBetterStackUser({ id: "u1", email: "a@b.c", name: "Austin" });
    expect(mock.calls).toEqual([
      ["user", { id: "u1", email: "a@b.c", username: "Austin" }],
    ]);

    setBetterStackUser(null);
    expect(mock.calls[1]).toEqual(["user", null]);
  });

  it("captures immediately once the tag's Sentry SDK is available", () => {
    const capture = vi.fn();
    mock.fn.Sentry = { captureException: capture };

    const error = new Error("boom");
    captureException(error);
    expect(capture).toHaveBeenCalledWith(error);
  });

  it("queues errors until the tag's SDK loads, then flushes them once", () => {
    vi.useFakeTimers();
    const error = new Error("early failure");
    captureException(error);
    expect(mock.fn.Sentry).toBeUndefined();

    const capture = vi.fn();
    mock.fn.Sentry = { captureException: capture };
    vi.advanceTimersByTime(100);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(error);

    vi.advanceTimersByTime(500);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("captures early uncaught errors and removes its listeners once ready", () => {
    vi.useFakeTimers();
    initBetterStackClient();
    const capture = vi.fn();
    mock.fn.Sentry = { captureException: capture };

    window.dispatchEvent(new ErrorEvent("error", { message: "early" }));
    expect(capture).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(100);
    window.dispatchEvent(new ErrorEvent("error", { message: "late" }));
    // The early listener was removed; the tag's own Sentry listener handles later errors.
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("is a no-op when the Better Stack tag is not on the page", () => {
    delete window.betterstack;
    expect(() => initBetterStackClient()).not.toThrow();
    expect(() => captureException(new Error("ignored"))).not.toThrow();
    expect(() => setBetterStackUser(null)).not.toThrow();
  });
});
