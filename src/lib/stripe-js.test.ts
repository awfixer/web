import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

async function freshLoadStripe() {
  vi.resetModules();
  return (await import("./stripe-js")).loadStripe;
}

function setStripeFactory(factory: unknown) {
  (window as unknown as { Stripe?: unknown }).Stripe = factory;
}

beforeEach(() => {
  setStripeFactory(undefined);
  document
    .querySelectorAll("script[data-stripe]")
    .forEach((script) => script.remove());
});

afterEach(() => {
  setStripeFactory(undefined);
});

describe("loadStripe", () => {
  test("rejects an empty publishable key", async () => {
    const loadStripe = await freshLoadStripe();
    await expect(loadStripe("")).rejects.toThrow("Stripe is not configured yet.");
  });

  test("resets after a failed script load so a retry can succeed", async () => {
    const loadStripe = await freshLoadStripe();
    const first = loadStripe("pk_test");
    const script = document.querySelector<HTMLScriptElement>(
      "script[data-stripe]",
    );
    expect(script).not.toBeNull();
    script!.dispatchEvent(new Event("error"));

    await expect(first).rejects.toThrow("Stripe.js failed to load.");
    expect(document.querySelector("script[data-stripe]")).toBeNull();

    const factory = vi.fn(() => ({ marker: "stripe-instance" }));
    setStripeFactory(factory);
    await expect(loadStripe("pk_test")).resolves.toEqual({
      marker: "stripe-instance",
    });
    expect(factory).toHaveBeenCalledWith("pk_test");
  });

  test("resets when the script loads without initializing Stripe", async () => {
    const loadStripe = await freshLoadStripe();
    const first = loadStripe("pk_test");
    const script = document.querySelector<HTMLScriptElement>(
      "script[data-stripe]",
    );
    expect(script).not.toBeNull();
    script!.dispatchEvent(new Event("load"));

    await expect(first).rejects.toThrow("Stripe.js did not initialize.");
    expect(document.querySelector("script[data-stripe]")).toBeNull();
  });
});
