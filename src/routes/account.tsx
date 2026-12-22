import { createFileRoute, redirect } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";
import {
  accountAddressesQuery,
  accountGiftCardsQuery,
  accountOrdersQuery,
  accountPaymentMethodsQuery,
  accountQuery,
  accountStoreCreditQuery,
  accountSubscriptionsQuery,
  notificationPreferencesQuery,
  prefetch,
} from "../lib/queries";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>) => ({
    verified: searchString(search.verified),
    error: searchString(search.error),
    emailChanged: searchString(search.emailChanged),
    paymentSetup: searchString(search.payment_setup),
    paymentSetupStatus: searchString(search.redirect_status),
  }),
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) {
      throw redirect({
        to: "/login",
        search: { redirect: "/account" },
      });
    }
  },
  loader: ({ context }) => {
    prefetch(context.queryClient, notificationPreferencesQuery());
    prefetch(context.queryClient, accountStoreCreditQuery());
    prefetch(context.queryClient, accountOrdersQuery());
    prefetch(context.queryClient, accountSubscriptionsQuery());
    prefetch(context.queryClient, accountGiftCardsQuery());
    prefetch(context.queryClient, accountAddressesQuery());
    prefetch(context.queryClient, accountPaymentMethodsQuery());
  },
  head: () =>
    pageHead(
      "Account - acw",
      "Manage your acw profile, email verification, security, API keys, JWTs, one-time sign-in links, notification preferences, store credit, orders, addresses, payment methods, subscriptions, and gift cards.",
    ),
  component: AccountRoute,
});

function AccountRoute() {
  const search = Route.useSearch();
  return (
    <AccountPage
      verified={search().verified}
      error={search().error}
      emailChanged={search().emailChanged}
      paymentSetupType={search().paymentSetup}
      paymentSetupStatus={search().paymentSetupStatus}
    />
  );
}
