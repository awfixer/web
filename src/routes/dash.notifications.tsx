import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";
import { notificationPreferencesQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/dash/notifications")({
  loader: ({ context }) => {
    prefetch(context.queryClient, notificationPreferencesQuery());
  },
  head: () =>
    pageHead(
      "Notifications - acw dashboard",
      "Choose which optional email updates your acw account receives.",
    ),
  component: () => <AccountPage section="notifications" />,
});
