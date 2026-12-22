import { createFileRoute, redirect } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";
import {
  accountQuery,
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
  },
  head: () =>
    pageHead(
      "Account - acw",
      "Manage your acw profile, email verification, security, and notification preferences.",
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
    />
  );
}
