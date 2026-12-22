import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";

export const Route = createFileRoute("/dash/developer")({
  head: () =>
    pageHead(
      "Developer - acw dashboard",
      "API keys, JWTs, and one-time sign-in links for your acw account.",
    ),
  component: () => <AccountPage section="developer" />,
});
