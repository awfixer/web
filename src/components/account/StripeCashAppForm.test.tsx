import { fireEvent, render } from "@solidjs/testing-library";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { expectNoAxeViolations } from "../../test/a11y";
import StripeCashAppForm from "./StripeCashAppForm";

const mocks = vi.hoisted(() => {
  const instance = {
    confirmCashappSetup: vi.fn(),
    retrieveSetupIntent: vi.fn(),
  };
  return {
    instance,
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

function requiresAction(mobileAuthUrl: string) {
  return {
    setupIntent: {
      status: "requires_action",
      next_action: {
        type: "cashapp_handle_redirect_or_display_qr_code",
        cashapp_handle_redirect_or_display_qr_code: {
          mobile_auth_url: mobileAuthUrl,
          qr_code: {
            image_url_png: "https://api.cash.app/qr/test.png",
            image_url_svg: "https://api.cash.app/qr/test.svg",
          },
        },
      },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.instance.confirmCashappSetup.mockResolvedValue({
    setupIntent: { status: "succeeded" },
  });
  mocks.instance.retrieveSetupIntent.mockResolvedValue({
    setupIntent: { status: "requires_action" },
  });
});

describe("<StripeCashAppForm />", () => {
  test("shows the authorization terms and confirms a Cash App Pay setup", async () => {
    const onSaved = vi.fn(async () => {});
    const { getByRole, getByText } = render(() => (
      <StripeCashAppForm onSaved={onSaved} onCancel={() => {}} />
    ));

    expect(
      getByText(/authorize acw to debit your Cash App account/i),
    ).toBeInTheDocument();
    fireEvent.click(
      getByRole("button", { name: "Continue with Cash App" }),
    );

    await vi.waitFor(() => {
      expect(onSaved).toHaveBeenCalled();
    });
    expect(mocks.createPaymentMethodSetup).toHaveBeenCalledWith("cashapp");
    expect(mocks.instance.confirmCashappSetup).toHaveBeenCalledWith(
      "seti_test_secret",
      {
        payment_method: { type: "cashapp" },
        return_url: expect.stringMatching(
          /^http:\/\/localhost:\d+\/dash\/shop\?payment_setup=cashapp$/,
        ),
      },
      { handleActions: false },
    );
  });

  test("shows the Cash App link and QR code, then saves after polling", async () => {
    vi.useFakeTimers();
    try {
      mocks.instance.confirmCashappSetup.mockResolvedValueOnce(
        requiresAction("https://pm-redirects.stripe.com/authorize/test"),
      );
      const onSaved = vi.fn(async () => {});
      const { getByRole, getByAltText } = render(() => (
        <StripeCashAppForm onSaved={onSaved} onCancel={() => {}} />
      ));

      fireEvent.click(
        getByRole("button", { name: "Continue with Cash App" }),
      );
      await vi.advanceTimersByTimeAsync(0);

      const link = getByRole("link", { name: /open cash app/i });
      expect(link).toHaveAttribute(
        "href",
        "https://pm-redirects.stripe.com/authorize/test",
      );
      expect(link).toHaveAttribute("target", "_blank");
      expect(getByAltText("Cash App Pay QR code")).toHaveAttribute(
        "src",
        "https://api.cash.app/qr/test.png",
      );

      mocks.instance.retrieveSetupIntent.mockResolvedValueOnce({
        setupIntent: { status: "succeeded" },
      });
      await vi.advanceTimersByTimeAsync(2_000);

      expect(mocks.instance.retrieveSetupIntent).toHaveBeenCalledWith(
        "seti_test_secret",
      );
      expect(onSaved).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("shows an error when Cash App authorization does not complete", async () => {
    mocks.instance.confirmCashappSetup.mockResolvedValueOnce({
      setupIntent: { status: "requires_action" },
    });
    const onSaved = vi.fn(async () => {});
    const { getByRole } = render(() => (
      <StripeCashAppForm onSaved={onSaved} onCancel={() => {}} />
    ));

    fireEvent.click(
      getByRole("button", { name: "Continue with Cash App" }),
    );

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent(
        "Cash App authorization did not complete. Try again.",
      );
    });
    expect(onSaved).not.toHaveBeenCalled();
  });

  test("Cash App authorization view passes axe checks", async () => {
    mocks.instance.confirmCashappSetup.mockResolvedValueOnce(
      requiresAction("https://pm-redirects.stripe.com/authorize/test"),
    );
    const { container, getByRole } = render(() => (
      <StripeCashAppForm onSaved={() => {}} onCancel={() => {}} />
    ));

    fireEvent.click(
      getByRole("button", { name: "Continue with Cash App" }),
    );
    await vi.waitFor(() => {
      expect(
        getByRole("link", { name: /open cash app/i }),
      ).toBeInTheDocument();
    });
    await expectNoAxeViolations(container);
  });

  test("shows the Stripe error when Cash App confirmation is rejected", async () => {
    mocks.instance.confirmCashappSetup.mockResolvedValueOnce({
      error: { message: "Cash App Pay is unavailable for this account." },
    });
    const onSaved = vi.fn(async () => {});
    const { getByRole } = render(() => (
      <StripeCashAppForm onSaved={onSaved} onCancel={() => {}} />
    ));

    fireEvent.click(
      getByRole("button", { name: "Continue with Cash App" }),
    );

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent(
        "Cash App Pay is unavailable for this account.",
      );
    });
    expect(onSaved).not.toHaveBeenCalled();
  });
});
