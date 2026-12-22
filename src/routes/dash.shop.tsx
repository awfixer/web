import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";
import {
  accountAddressesQuery,
  accountGiftCardsQuery,
  accountOrdersQuery,
  accountPaymentMethodsQuery,
  accountStoreCreditQuery,
  accountSubscriptionsQuery,
  prefetch,
} from "../lib/queries";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/dash/shop")({
  validateSearch: (search: Record<string, unknown>) => ({
    verified: searchString(search.verified),
    error: searchString(search.error),
    emailChanged: searchString(search.emailChanged),
    paymentSetup: searchString(search.payment_setup),
    paymentSetupStatus: searchString(search.redirect_status),
  }),
  loader: ({ context }) => {
    prefetch(context.queryClient, accountStoreCreditQuery());
    prefetch(context.queryClient, accountOrdersQuery());
    prefetch(context.queryClient, accountSubscriptionsQuery());
    prefetch(context.queryClient, accountGiftCardsQuery());
    prefetch(context.queryClient, accountAddressesQuery());
    prefetch(context.queryClient, accountPaymentMethodsQuery());
  },
  head: () =>
    pageHead(
      "Shop - acw dashboard",
      "Store credit, orders, addresses, payment methods, subscriptions, and gift cards.",
    ),
  component: DashShopRoute,
});

function DashShopRoute() {
  const search = Route.useSearch();
  return (
    <AccountPage
      section="shop"
      verified={search().verified}
      error={search().error}
      emailChanged={search().emailChanged}
      paymentSetupType={search().paymentSetup}
      paymentSetupStatus={search().paymentSetupStatus}
    />
  );
}
