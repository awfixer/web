import { createFileRoute } from "@tanstack/solid-router";

import SubscriptionsPage from "../components/SubscriptionsPage";
import { pageHead } from "../lib/meta";
import { prefetch, subscriptionOverviewQuery } from "../lib/queries";
import { searchString } from "../lib/search";

export const Route = createFileRoute("/dash/subscriptions")({
  validateSearch: (search: Record<string, unknown>) => ({
    plan: searchString(search.plan),
  }),
  loader: ({ context }) => {
    prefetch(context.queryClient, subscriptionOverviewQuery());
  },
  head: () =>
    pageHead(
      "Subscriptions - acw dashboard",
      "Manage Base, Pro, and Max memberships paid with store credit or a saved card.",
    ),
  component: DashSubscriptionsRoute,
});

function DashSubscriptionsRoute() {
  const search = Route.useSearch();
  return <SubscriptionsPage preferredPlan={search().plan} />;
}
