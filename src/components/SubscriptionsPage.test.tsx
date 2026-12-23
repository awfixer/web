import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type {
  AccountSubscription,
  AccountSubscriptionOverview,
  SubscriptionPlan,
} from "../lib/account-types";
import {
  createQueryClient,
  subscriptionOverviewQuery,
} from "../lib/queries";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import SubscriptionsPage from "./SubscriptionsPage";

const subscriptionMocks = vi.hoisted(() => ({
  getSubscriptionOverview: vi.fn(),
  subscribeToPlan: vi.fn(),
  pauseSubscription: vi.fn(),
  resumeSubscription: vi.fn(),
  cancelSubscription: vi.fn(),
  changeSubscriptionPlan: vi.fn(),
  changeSubscriptionFunding: vi.fn(),
  retrySubscriptionPayment: vi.fn(),
}));

vi.mock("../lib/subscriptions", () => subscriptionMocks);

const plans: SubscriptionPlan[] = [
  {
    tier: "base",
    title: "Base",
    handle: "base",
    description: "The Base membership, billed monthly.",
    features: [],
    productId: "prod_base",
    variantId: "variant_base",
    variantTitle: "Monthly",
    price: 5,
    currencyCode: "usd",
    intervalLabel: "Month",
    available: true,
  },
  {
    tier: "pro",
    title: "Pro",
    handle: "pro",
    description: "The Pro membership, billed monthly.",
    features: [],
    productId: "prod_pro",
    variantId: "variant_pro",
    variantTitle: "Monthly",
    price: 25,
    currencyCode: "usd",
    intervalLabel: "Month",
    available: true,
  },
  {
    tier: "max",
    title: "Max",
    handle: "max",
    description: "The Max membership, billed monthly.",
    features: [],
    productId: "prod_max",
    variantId: "variant_max",
    variantTitle: "Monthly",
    price: 100,
    currencyCode: "usd",
    intervalLabel: "Month",
    available: true,
  },
];

const activeBase: AccountSubscription = {
  id: "sub_base",
  reference: "SUB-1",
  status: "active",
  tier: "base",
  productTitle: "Base",
  variantTitle: "Monthly",
  price: 5,
  currencyCode: "usd",
  intervalLabel: "Every month",
  createdAt: "2026-12-01T00:00:00.000Z",
  startedAt: "2026-12-01T00:00:00.000Z",
  nextRenewalAt: "2027-01-01T00:00:00.000Z",
  lastRenewalAt: null,
  pausedAt: null,
  cancelledAt: null,
  cancelEffectiveAt: null,
  skipNextCycle: false,
  isTrial: false,
  trialEndsAt: null,
  funding: { type: "store_credit", methodId: "sc_1" },
  scheduledPlan: null,
  paymentRecovery: null,
};

function makeOverview(
  overrides: Partial<AccountSubscriptionOverview> = {},
): AccountSubscriptionOverview {
  return {
    configured: true,
    plans,
    subscriptions: [],
    storeCreditAccounts: [{ id: "sc_1", currencyCode: "usd", balance: 30 }],
    cards: [
      {
        id: "pm_card",
        brand: "visa",
        last4: "4242",
        expMonth: 4,
        expYear: 2030,
        isDefault: true,
      },
    ],
    currencyCode: "usd",
    paymentProviders: { storeCredit: true, card: true },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPage(view: AccountSubscriptionOverview, preferredPlan?: string) {
  subscriptionMocks.getSubscriptionOverview.mockResolvedValue(view);
  const queryClient = createQueryClient();
  queryClient.setQueryData(subscriptionOverviewQuery().queryKey, view);
  const router = createTestRouter("/");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <SubscriptionsPage preferredPlan={preferredPlan} />
      </TestRouter>
    </QueryClientProvider>
  ));
}

describe("SubscriptionsPage", () => {
  test("shows the three plans and subscribes with store credit", async () => {
    const subscribed = makeOverview({ subscriptions: [activeBase] });
    subscriptionMocks.subscribeToPlan.mockResolvedValue({
      ok: true,
      overview: subscribed,
    });
    const { getAllByText, getByRole, getByText } = renderPage(makeOverview());

    expect(getByRole("heading", { level: 1, name: "Subscriptions" })).toBeInTheDocument();
    expect(getByRole("heading", { level: 3, name: "Base" })).toBeInTheDocument();
    expect(getByRole("heading", { level: 3, name: "Pro" })).toBeInTheDocument();
    expect(getByRole("heading", { level: 3, name: "Max" })).toBeInTheDocument();
    expect(getAllByText(/\$5\.00/).length).toBeGreaterThan(0);
    expect(getAllByText(/\$25\.00/).length).toBeGreaterThan(0);
    expect(getAllByText(/\$100\.00/).length).toBeGreaterThan(0);

    const radio = getByRole("radio", { name: /Store credit/i });
    expect(radio).toBeChecked();

    fireEvent.click(getByRole("button", { name: "Subscribe to Base" }));
    flush();

    expect(subscriptionMocks.subscribeToPlan).toHaveBeenCalledWith({
      plan: "base",
      funding: "store_credit",
      paymentMethodId: null,
    });
    await vi.waitFor(() => {
      expect(getByText(/You're subscribed to Base/)).toBeInTheDocument();
    });
  });

  test("selecting Max falls back to the saved card when store credit is short", () => {
    const { getByRole, getAllByRole } = renderPage(makeOverview());

    // Base is preselected, so Pro and Max show "Choose plan"; pick Max.
    const chooseButtons = getAllByRole("button", { name: "Choose plan" });
    fireEvent.click(chooseButtons[1]!);
    flush();

    const cardRadio = getByRole("radio", { name: /Saved card/i });
    expect(cardRadio).toBeChecked();
    expect(getByRole("radio", { name: /Store credit/i })).toBeDisabled();
    expect(getByRole("button", { name: "Subscribe to Max" })).toBeEnabled();
  });

  test("pauses, confirms cancellation, and retries a failed payment", async () => {
    const pastDue: AccountSubscription = {
      ...activeBase,
      id: "sub_pro",
      reference: "SUB-9",
      tier: "pro",
      productTitle: "Pro",
      price: 25,
      funding: { type: "card", methodId: "pm_card" },
      paymentRecovery: {
        state: "retry_scheduled",
        retryEligible: true,
        attemptCount: 1,
        maxAttempts: 4,
        nextRetryAt: "2027-01-03T00:00:00.000Z",
        lastErrorCode: "card_declined",
        lastErrorMessage: "Your card was declined.",
      },
    };
    const paused: AccountSubscription = {
      ...pastDue,
      status: "paused",
      paymentRecovery: null,
    };
    subscriptionMocks.retrySubscriptionPayment.mockResolvedValue({
      ok: true,
      overview: makeOverview({ subscriptions: [pastDue] }),
    });
    subscriptionMocks.pauseSubscription.mockResolvedValue({
      ok: true,
      overview: makeOverview({ subscriptions: [paused] }),
    });
    subscriptionMocks.cancelSubscription.mockResolvedValue({
      ok: true,
      overview: makeOverview({ subscriptions: [] }),
    });

    const { getByRole, getByText } = renderPage(
      makeOverview({
        subscriptions: [pastDue],
        storeCreditAccounts: [{ id: "sc_1", currencyCode: "usd", balance: 0 }],
      }),
    );

    expect(getByText("Payment needs attention")).toBeInTheDocument();
    expect(getByText(/Your card was declined/)).toBeInTheDocument();
    fireEvent.click(getByRole("button", { name: "Retry payment" }));
    flush();
    expect(subscriptionMocks.retrySubscriptionPayment).toHaveBeenCalledWith("sub_pro");
    await vi.waitFor(() => {
      expect(getByText("Payment retry attempted.")).toBeInTheDocument();
    });

    fireEvent.click(getByRole("button", { name: "Pause renewal" }));
    flush();
    expect(subscriptionMocks.pauseSubscription).toHaveBeenCalledWith("sub_pro");
    await vi.waitFor(() => {
      expect(getByRole("button", { name: "Resume renewal" })).toBeInTheDocument();
    });

    fireEvent.click(getByRole("button", { name: "Cancel renewal" }));
    flush();
    fireEvent.click(getByRole("button", { name: "Confirm cancel" }));
    await vi.waitFor(() => {
      expect(subscriptionMocks.cancelSubscription).toHaveBeenCalledWith("sub_pro");
    });
  });

  test("changes the funding source on the current subscription", () => {
    const overview = makeOverview({
      subscriptions: [activeBase],
      storeCreditAccounts: [{ id: "sc_1", currencyCode: "usd", balance: 30 }],
    });
    subscriptionMocks.changeSubscriptionFunding.mockResolvedValue({
      ok: true,
      overview: {
        ...overview,
        subscriptions: [
          {
            ...activeBase,
            funding: { type: "card", methodId: "pm_card" },
          },
        ],
      },
    });
    const { container, getAllByRole, getByRole } = renderPage(overview);

    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    details!.open = true;
    const cardRadios = getAllByRole("radio", { name: /Saved card/i });
    fireEvent.click(cardRadios[cardRadios.length - 1]!);
    flush();

    fireEvent.click(getByRole("button", { name: "Use this payment method" }));
    flush();
    expect(subscriptionMocks.changeSubscriptionFunding).toHaveBeenCalledWith(
      "sub_base",
      { funding: "card", paymentMethodId: "pm_card" },
    );
  });

  test("shows the friendly server error instead of a masked failure", async () => {
    subscriptionMocks.subscribeToPlan.mockResolvedValue({
      ok: false,
      error: "You do not have a store credit account in USD.",
    });
    const { getByRole, getByText } = renderPage(makeOverview());

    fireEvent.click(getByRole("button", { name: "Subscribe to Base" }));
    flush();

    await vi.waitFor(() => {
      expect(
        getByText("You do not have a store credit account in USD."),
      ).toBeInTheDocument();
    });
  });

  test("does not count foreign-currency store credit as spendable", () => {
    const { getByRole, getByText } = renderPage(
      makeOverview({
        currencyCode: "usd",
        storeCreditAccounts: [
          { id: "sc_eur", currencyCode: "eur", balance: 100 },
        ],
        cards: [],
      }),
    );

    expect(getByRole("radio", { name: /Store credit/i })).toBeDisabled();
    expect(getByRole("radio", { name: /Saved card/i })).toBeDisabled();
    expect(getByRole("button", { name: "Subscribe to Base" })).toBeDisabled();
    expect(
      getByText(/Add store credit covering the plan price or a saved card/),
    ).toBeInTheDocument();
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderPage(
      makeOverview({ subscriptions: [activeBase] }),
    );
    await expectNoAxeViolations(container);
  });
});
