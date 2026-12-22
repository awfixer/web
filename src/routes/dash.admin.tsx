import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";

export const Route = createFileRoute("/dash/admin")({
  head: () =>
    pageHead(
      "Administration - acw dashboard",
      "Account administration for acw admins.",
    ),
  component: () => <AccountPage section="admin" />,
});
