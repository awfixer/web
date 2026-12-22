import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";

export const Route = createFileRoute("/dash/security")({
  head: () =>
    pageHead(
      "Security - acw dashboard",
      "Profile, email, passkeys, password, sessions, and account deletion.",
    ),
  component: () => <AccountPage section="security" />,
});
