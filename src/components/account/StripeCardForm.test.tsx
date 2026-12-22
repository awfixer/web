import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { describe, expect, test, vi } from "vitest";

import StripeCardForm from "./StripeCardForm";

const mocks = vi.hoisted(() => {
  let changeHandler: ((event: { complete?: boolean }) => void) | undefined;
  const card = {
    mount: vi.fn(),
    destroy: vi.fn(),
    on: vi.fn(
      (_event: "change", handler: (event: { complete?: boolean }) => void) => {
        changeHandler = handler;
      },
    ),
  };
  const instance = {
    elements: vi.fn(() => ({ create: vi.fn(() => card) })),
    confirmCardSetup: vi.fn(async () => ({
      setupIntent: { status: "succeeded" },
    })),
  };
  return {
    card,
    instance,
    triggerChange: (event: { complete?: boolean }) =>
      changeHandler?.(event),
    loadStripe: vi.fn(async () => instance),
    createPaymentMethodSetup: vi.fn(async () => ({
      clientSecret: "seti_test_secret",
    })),
  };
});

vi.mock("virtual:solid-env/client", () => ({
  env: { VITE_STRIPE_PUBLISHABLE_KEY: "pk_test_dashboard" },
}));
vi.mock("../../lib/stripe-js", () => ({ loadStripe: mocks.loadStripe }));
vi.mock("../../lib/account-actions", () => ({
  createPaymentMethodSetup: mocks.createPaymentMethodSetup,
}));

describe("<StripeCardForm />", () => {
  test("mounts the card element and confirms a SetupIntent before saving", async () => {
    const onSaved = vi.fn(async () => {});
    const { getByLabelText, getByRole } = render(() => (
      <StripeCardForm onSaved={onSaved} onCancel={() => {}} />
    ));

    await vi.waitFor(() => {
      expect(mocks.card.mount).toHaveBeenCalled();
    });
    const submit = getByRole("button", { name: "Save card" });
    expect(submit).toBeDisabled();

    fireEvent.input(getByLabelText("Name on card (optional)"), {
      target: { value: "Ada Lovelace" },
    });
    mocks.triggerChange({ complete: true });
    flush();
    expect(submit).not.toBeDisabled();

    fireEvent.click(submit);
    await vi.waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(mocks.createPaymentMethodSetup).toHaveBeenCalledWith("card");
    expect(mocks.instance.confirmCardSetup).toHaveBeenCalledWith(
      "seti_test_secret",
      {
        payment_method: {
          card: mocks.card,
          billing_details: { name: "Ada Lovelace" },
        },
      },
    );
  });
});
