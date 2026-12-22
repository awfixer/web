import { createFileRoute } from "@tanstack/solid-router";

import ConnectionsPage from "../components/ConnectionsPage";
import { pageHead } from "../lib/meta";
import { botDashboardQuery, prefetch } from "../lib/queries";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/dash/connections")({
  validateSearch: (search: Record<string, unknown>) => ({
    linked: searchString(search.linked),
    error: searchString(search.error),
  }),
  loader: ({ context }) => {
    prefetch(context.queryClient, botDashboardQuery());
  },
  head: () =>
    pageHead(
      "Connections - acw dashboard",
      "Link Discord, Spotify, and GitHub to your acw account for Kingdombot.",
    ),
  component: ConnectionsRoute,
});

function ConnectionsRoute() {
  const search = Route.useSearch();
  return <ConnectionsPage linked={search().linked} error={search().error} />;
}
