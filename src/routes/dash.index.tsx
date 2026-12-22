import { createFileRoute } from "@tanstack/solid-router";

import DashOverviewPage from "../components/DashOverviewPage";
import { pageHead } from "../lib/meta";
import { botDashboardQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/dash/")({
  loader: ({ context }) => {
    prefetch(context.queryClient, botDashboardQuery());
  },
  head: () =>
    pageHead(
      "Overview - acw dashboard",
      "Your acw account and Kingdombot in one dashboard.",
    ),
  component: DashOverviewPage,
});
