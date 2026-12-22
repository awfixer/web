import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import type { JSX } from "@solidjs/web";
import type { ParentProps } from "solid-js";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type {
  AccountAddressesView,
  AccountGiftCardsView,
  AccountOrdersView,
  AccountPaymentMethodsView,
  AccountStoreCreditView,
  AccountSubscriptionsView,
} from "../../lib/account-types";
import {
  accountAddressesQuery,
  accountGiftCardsQuery,
  accountOrdersQuery,
  accountPaymentMethodsQuery,
  accountStoreCreditQuery,
  accountSubscriptionsQuery,
  createQueryClient,
} from "../../lib/queries";
import { expectNoAxeViolations } from "../../test/a11y";
import { TestRouter, createTestRouter } from "../../test/router";
import AddressesPanel from "./AddressesPanel";
import GiftCardsPanel from "./GiftCardsPanel";
import OrdersPanel from "./OrdersPanel";
import PaymentMethodsPanel from "./PaymentMethodsPanel";
import StoreCreditPanel from "./StoreCreditPanel";
import SubscriptionsPanel from "./SubscriptionsPanel";

const actionMocks = vi.hoisted(() => ({
  createAccountAddress: vi.fn(),
  updateAccountAddress: vi.fn(),
  deleteAccountAddress: vi.fn(),
  createPaymentMethodSetup: vi.fn(),
  deleteAccountPaymentMethodAction: vi.fn(),
  setDefaultAccountPaymentMethodAction: vi.fn(),
}));

vi.mock("../../lib/account-actions", () => actionMocks);
vi.mock("virtual:solid-env/client", () => ({
  env: { VITE_STRIPE_PUBLISHABLE_KEY: "pk_test_panel" },
}));

const storeCreditView: AccountStoreCreditView = {
  configured: true,
  accounts: [
    {
      currencyCode: "usd",
      balance: 1_000_000,
      credits: 1_000_000,
      debits: 0,
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
      transactions: [
        {
          type: "credit",
          amount: 1_000_000,
          note: "Welcome credit",
          reference: "admin",
          referenceId: "user_1",
          createdAt: "2026-12-21T00:00:00.000Z",
        },
      ],
    },
  ],
};

const ordersView: AccountOrdersView = {
  configured: true,
  orders: [
    {
      displayId: "1042",
      createdAt: "2026-12-20T12:00:00.000Z",
      status: "completed",
      paymentStatus: "captured",
      fulfillmentStatus: "fulfilled",
      currencyCode: "usd",
      total: 84.5,
      subtotal: 80,
      shippingTotal: 4.5,
      taxTotal: 0,
      discountTotal: 0,
      itemCount: 2,
      items: [
        {
          title: "Field Hoodie",
          variantTitle: "Black / M",
          quantity: 2,
          total: 80,
          thumbnail: null,
        },
      ],
    },
  ],
  count: 1,
  limit: 10,
  offset: 0,
};

const subscriptionsView: AccountSubscriptionsView = {
  configured: true,
  subscriptions: [
    {
      reference: "sub_123",
      status: "active",
      createdAt: "2026-12-01T00:00:00.000Z",
      productTitle: "Daily Coffee",
      variantTitle: "Whole bean",
      thumbnail: null,
      frequencyLabel: "Every month",
      nextRenewalAt: "2027-01-01T00:00:00.000Z",
      skipNextCycle: false,
      isTrial: false,
      trialEndsAt: null,
      unitPrice: 18,
      currencyCode: "usd",
    },
  ],
};

const giftCardsView: AccountGiftCardsView = {
  configured: true,
  giftCards: [
    {
      code: "GIFT-ABCD-EFGH-IJKL-MNOP",
      value: 50,
      currencyCode: "usd",
      status: "pending",
      expiresAt: null,
      note: "For a friend",
      createdAt: "2026-12-20T00:00:00.000Z",
    },
  ],
};

const addressesView: AccountAddressesView = {
  configured: true,
  addresses: [
    {
      id: "cuaddr_test",
      label: "Home",
      firstName: "Ada",
      lastName: "Lovelace",
      company: null,
      line1: "1 Engine Lane",
      line2: "Apt 2",
      city: "Oakland",
      province: "CA",
      postalCode: "94607",
      countryCode: "us",
      phone: null,
      isDefaultShipping: true,
      isDefaultBilling: true,
    },
  ],
};

const paymentMethodsView: AccountPaymentMethodsView = {
  configured: true,
  enabled: true,
  paymentMethods: [
    {
      id: "pm_test",
      type: "card",
      brand: "visa",
      last4: "4242",
      expMonth: 4,
      expYear: 2028,
      holderName: "Ada Lovelace",
      cashtag: null,
      isDefault: true,
      createdAt: "2026-12-21T00:00:00.000Z",
    },
  ],
};

const cashAppView: AccountPaymentMethodsView = {
  configured: true,
  enabled: true,
  paymentMethods: [
    {
      id: "pm_cashapp_test",
      type: "cashapp",
      brand: "cashapp",
      last4: null,
      expMonth: null,
      expYear: null,
      holderName: null,
      cashtag: "$adalovelace",
      isDefault: false,
      createdAt: "2026-12-21T00:00:00.000Z",
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPanel(
  panel: () => JSX.Element,
  seed: (queryClient: ReturnType<typeof createQueryClient>) => void,
) {
  const queryClient = createQueryClient();
  seed(queryClient);
  const router = createTestRouter("/");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>{panel()}</TestRouter>
    </QueryClientProvider>
  ));
}

function Wrapper(props: ParentProps) {
  return (
    <main>
      <h1>Your account</h1>
      <h2>Shop</h2>
      {props.children}
    </main>
  );
}

describe("account commerce panels", () => {
  test("StoreCreditPanel renders balances, notes, and signed ledger rows", () => {
    const { container, getByRole, getByText } = renderPanel(
      () => <StoreCreditPanel />,
      (client) => {
        client.setQueryData(accountStoreCreditQuery().queryKey, storeCreditView);
      },
    );

    expect(
      getByRole("heading", { level: 3, name: "Store credit" }),
    ).toBeInTheDocument();
    expect(
      container.querySelector(".account-credit-amount")?.textContent,
    ).toMatch(/\$1,000,000\.00/);
    expect(getByText("Recent activity (1)")).toBeInTheDocument();
    expect(getByText("Welcome credit")).toBeInTheDocument();
    expect(getByText("Credit")).toBeInTheDocument();
  });

  test("StoreCreditPanel renders zero and empty states", async () => {
    const empty = renderPanel(() => <StoreCreditPanel />, (client) => {
      client.setQueryData(accountStoreCreditQuery().queryKey, {
        configured: true,
        accounts: [],
      } satisfies AccountStoreCreditView);
    });
    expect(empty.getByText("No store credit yet.")).toBeInTheDocument();

    const error = renderPanel(() => <StoreCreditPanel />, (client) => {
      client.setQueryData(accountStoreCreditQuery().queryKey, {
        configured: true,
        accounts: [],
        error: "Your store credit could not be loaded right now.",
      } satisfies AccountStoreCreditView);
    });
    expect(error.getByRole("alert")).toHaveTextContent(
      "Your store credit could not be loaded right now.",
    );
  });

  test("OrdersPanel renders recent orders with items, totals, and status tags", () => {
    const { getByRole, getByText } = renderPanel(() => <OrdersPanel />, (client) => {
      client.setQueryData(accountOrdersQuery().queryKey, ordersView);
    });

    expect(
      getByRole("heading", { level: 3, name: "Orders" }),
    ).toBeInTheDocument();
    expect(getByText("Order #1042")).toBeInTheDocument();
    expect(getByText("Field Hoodie — Black / M")).toBeInTheDocument();
    expect(getByText("Paid")).toBeInTheDocument();
    expect(getByText("Fulfilled")).toBeInTheDocument();
    expect(getByText("Total")).toBeInTheDocument();
  });

  test("OrdersPanel renders an empty state linking to the shop", () => {
    const { getByRole } = renderPanel(() => <OrdersPanel />, (client) => {
      client.setQueryData(accountOrdersQuery().queryKey, {
        configured: true,
        orders: [],
        count: 0,
        limit: 10,
        offset: 0,
      } satisfies AccountOrdersView);
    });

    expect(getByRole("link", { name: "Browse the shop" })).toHaveAttribute(
      "href",
      "/shop",
    );
  });

  test("SubscriptionsPanel renders recurring details", () => {
    const { getByRole, getByText } = renderPanel(
      () => <SubscriptionsPanel />,
      (client) => {
        client.setQueryData(
          accountSubscriptionsQuery().queryKey,
          subscriptionsView,
        );
      },
    );

    expect(
      getByRole("heading", { level: 3, name: "Subscriptions" }),
    ).toBeInTheDocument();
    expect(getByText("Daily Coffee")).toBeInTheDocument();
    expect(getByText(/sub_123/)).toHaveTextContent("Every month");
    expect(getByText("Active")).toBeInTheDocument();
  });

  test("GiftCardsPanel renders code and value", () => {
    const { getByRole, getByText } = renderPanel(() => <GiftCardsPanel />, (client) => {
      client.setQueryData(accountGiftCardsQuery().queryKey, giftCardsView);
    });

    expect(
      getByRole("heading", { level: 3, name: "Gift cards" }),
    ).toBeInTheDocument();
    expect(getByText("GIFT-ABCD-EFGH-IJKL-MNOP")).toBeInTheDocument();
    expect(getByText("Pending")).toBeInTheDocument();
  });

  test("AddressesPanel renders saved addresses without color-only defaults", () => {
    const { getByRole, getByText } = renderPanel(() => <AddressesPanel />, (client) => {
      client.setQueryData(accountAddressesQuery().queryKey, addressesView);
    });

    expect(
      getByRole("heading", { level: 3, name: "Addresses" }),
    ).toBeInTheDocument();
    expect(getByText("Ada Lovelace")).toBeInTheDocument();
    expect(getByText("Default shipping")).toBeInTheDocument();
    expect(getByText("Default billing")).toBeInTheDocument();
    expect(getByRole("button", { name: "Add address" })).toBeInTheDocument();
    expect(getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });

  test("AddressesPanel creates a new address through the action", async () => {
    const savedAddresses: AccountAddressesView = {
      ...addressesView,
      addresses: [
        ...addressesView.addresses,
        {
          id: "cuaddr_new",
          label: "Work",
          firstName: "Grace",
          lastName: "Hopper",
          company: "Navy",
          line1: "2 Compiler Road",
          line2: null,
          city: "Arlington",
          province: "VA",
          postalCode: "22201",
          countryCode: "us",
          phone: null,
          isDefaultShipping: false,
          isDefaultBilling: false,
        },
      ],
    };
    actionMocks.createAccountAddress.mockResolvedValue(savedAddresses);
    const { getByLabelText, getByRole, getByText } = renderPanel(
      () => <AddressesPanel />,
      (client) => {
        client.setQueryData(accountAddressesQuery().queryKey, addressesView);
      },
    );

    fireEvent.click(getByRole("button", { name: "Add address" }));
    flush();
    fireEvent.input(getByLabelText("Label (optional)"), {
      target: { value: "Work" },
    });
    fireEvent.input(getByLabelText("First name"), {
      target: { value: "Grace" },
    });
    fireEvent.input(getByLabelText("Last name"), {
      target: { value: "Hopper" },
    });
    fireEvent.input(getByLabelText("Address line 1"), {
      target: { value: "2 Compiler Road" },
    });
    fireEvent.input(getByLabelText("City"), {
      target: { value: "Arlington" },
    });
    fireEvent.click(getByRole("button", { name: "Save address" }));

    await vi.waitFor(() => {
      expect(actionMocks.createAccountAddress).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: "Grace",
          lastName: "Hopper",
          line1: "2 Compiler Road",
          city: "Arlington",
          countryCode: "US",
        }),
      );
      expect(getByText("Grace Hopper")).toBeInTheDocument();
      expect(getByText("Address saved.")).toBeInTheDocument();
    });
  });

  test("AddressesPanel edits an existing address", async () => {
    const editedView: AccountAddressesView = {
      ...addressesView,
      addresses: [
        {
          ...addressesView.addresses[0]!,
          city: "Berkeley",
          isDefaultBilling: false,
        },
      ],
    };
    actionMocks.updateAccountAddress.mockResolvedValue(editedView);
    const { getByLabelText, getByRole, getByText } = renderPanel(
      () => <AddressesPanel />,
      (client) => {
        client.setQueryData(accountAddressesQuery().queryKey, addressesView);
      },
    );

    fireEvent.click(getByRole("button", { name: "Edit" }));
    flush();
    expect(getByLabelText("City")).toHaveValue("Oakland");
    fireEvent.input(getByLabelText("City"), {
      target: { value: "Berkeley" },
    });
    fireEvent.click(getByRole("button", { name: "Save address" }));

    await vi.waitFor(() => {
      expect(actionMocks.updateAccountAddress).toHaveBeenCalledWith(
        "cuaddr_test",
        expect.objectContaining({
          firstName: "Ada",
          city: "Berkeley",
          isDefaultShipping: true,
          isDefaultBilling: true,
        }),
      );
      expect(getByText("Berkeley, CA 94607")).toBeInTheDocument();
      expect(getByText("Address updated.")).toBeInTheDocument();
    });
  });

  test("PaymentMethodsPanel renders saved cards and default state", () => {
    const { getByRole, getByText } = renderPanel(
      () => <PaymentMethodsPanel />,
      (client) => {
        client.setQueryData(
          accountPaymentMethodsQuery().queryKey,
          paymentMethodsView,
        );
      },
    );

    expect(
      getByRole("heading", { level: 3, name: "Payment methods" }),
    ).toBeInTheDocument();
    expect(getByText("Visa")).toBeInTheDocument();
    expect(getByText(/ending in 4242/)).toBeInTheDocument();
    expect(getByText("Default")).toBeInTheDocument();
    expect(getByText(/expires 04\/28/)).toBeInTheDocument();
    expect(getByRole("button", { name: "Add card" })).toBeInTheDocument();
    expect(
      getByRole("button", { name: "Add Cash App Pay" }),
    ).toBeInTheDocument();
  });

  test("PaymentMethodsPanel renders a saved Cash App Pay account", () => {
    const { getByRole, getByText } = renderPanel(
      () => <PaymentMethodsPanel />,
      (client) => {
        client.setQueryData(accountPaymentMethodsQuery().queryKey, cashAppView);
      },
    );

    expect(getByText("Cash App Pay")).toBeInTheDocument();
    expect(getByText("$adalovelace")).toBeInTheDocument();
    expect(getByRole("button", { name: "Set default" })).toBeInTheDocument();
  });

  test("PaymentMethodsPanel opens the Cash App Pay form", () => {
    const { getByRole } = renderPanel(
      () => <PaymentMethodsPanel />,
      (client) => {
        client.setQueryData(
          accountPaymentMethodsQuery().queryKey,
          paymentMethodsView,
        );
      },
    );

    fireEvent.click(getByRole("button", { name: "Add Cash App Pay" }));
    flush();
    expect(
      getByRole("form", { name: "Add Cash App Pay" }),
    ).toBeInTheDocument();
    expect(
      getByRole("button", { name: "Continue with Cash App" }),
    ).toBeInTheDocument();
    expect(
      getByRole("link", { name: "acw's terms" }),
    ).toHaveAttribute("href", "/legal");
  });

  test("PaymentMethodsPanel removes a card after confirmation", async () => {
    const emptyView: AccountPaymentMethodsView = {
      configured: true,
      enabled: true,
      paymentMethods: [],
    };
    actionMocks.deleteAccountPaymentMethodAction.mockResolvedValue(emptyView);
    const { getByRole, getByText } = renderPanel(
      () => <PaymentMethodsPanel />,
      (client) => {
        client.setQueryData(
          accountPaymentMethodsQuery().queryKey,
          paymentMethodsView,
        );
      },
    );

    fireEvent.click(getByRole("button", { name: "Remove" }));
    flush();
    fireEvent.click(getByRole("button", { name: "Confirm remove" }));

    await vi.waitFor(() => {
      expect(actionMocks.deleteAccountPaymentMethodAction).toHaveBeenCalledWith(
        "pm_test",
      );
      expect(getByText("Payment method removed.")).toBeInTheDocument();
      expect(getByText("No saved payment methods yet.")).toBeInTheDocument();
    });
  });

  test("Cash App Pay form passes component-level axe checks", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(
      accountPaymentMethodsQuery().queryKey,
      paymentMethodsView,
    );
    const router = createTestRouter("/");
    const { container, getByRole } = render(() => (
      <QueryClientProvider client={queryClient}>
        <TestRouter router={router}>
          <Wrapper>
            <PaymentMethodsPanel />
          </Wrapper>
        </TestRouter>
      </QueryClientProvider>
    ));

    fireEvent.click(getByRole("button", { name: "Add Cash App Pay" }));
    flush();
    expect(
      getByRole("form", { name: "Add Cash App Pay" }),
    ).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  test("commerce panels pass component-level axe checks", async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(accountStoreCreditQuery().queryKey, storeCreditView);
    queryClient.setQueryData(accountOrdersQuery().queryKey, ordersView);
    queryClient.setQueryData(accountSubscriptionsQuery().queryKey, subscriptionsView);
    queryClient.setQueryData(accountGiftCardsQuery().queryKey, giftCardsView);
    queryClient.setQueryData(accountAddressesQuery().queryKey, addressesView);
    queryClient.setQueryData(
      accountPaymentMethodsQuery().queryKey,
      paymentMethodsView,
    );
    const router = createTestRouter("/");
    const { container } = render(() => (
      <QueryClientProvider client={queryClient}>
        <TestRouter router={router}>
          <Wrapper>
            <StoreCreditPanel />
            <OrdersPanel />
            <AddressesPanel />
            <PaymentMethodsPanel />
            <SubscriptionsPanel />
            <GiftCardsPanel />
          </Wrapper>
        </TestRouter>
      </QueryClientProvider>
    ));

    await expectNoAxeViolations(container);
  });
});
