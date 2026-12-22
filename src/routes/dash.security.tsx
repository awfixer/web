import { createFileRoute } from "@tanstack/solid-router";

import AccountPage from "../components/AccountPage";
import { pageHead } from "../lib/meta";
import { searchString } from "../lib/search";

// The change-email flow returns to /dash/security?emailChanged=1, so the
// search params must survive TanStack's canonicalization (searchString keeps
// them strings; numeric-looking values otherwise become numbers).
export const Route = createFileRoute("/dash/security")({
  validateSearch: (search: Record<string, unknown>) => ({
    verified: searchString(search.verified),
    error: searchString(search.error),
    emailChanged: searchString(search.emailChanged),
  }),
  head: () =>
    pageHead(
      "Security - acw dashboard",
      "Profile, email, passkeys, password, sessions, and account deletion.",
    ),
  component: DashSecurityRoute,
});

function DashSecurityRoute() {
  const search = Route.useSearch();
  return (
    <AccountPage
      section="security"
      verified={search().verified}
      error={search().error}
      emailChanged={search().emailChanged}
    />
  );
}
