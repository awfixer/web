import { createFileRoute } from "@tanstack/solid-router";

import OneTimeTokenPage from "../components/OneTimeTokenPage";
import { pageHead } from "../lib/meta";
import { safeRedirectTarget } from "../lib/mfa";
import { searchString } from "../lib/search";


export const Route = createFileRoute("/one-time-token")({
  validateSearch: (search: Record<string, unknown>) => ({
    token: searchString(search.token),
    redirect: safeRedirectTarget(search.redirect),
  }),
  head: () =>
    pageHead(
      "One-time sign-in - acw",
      "Verify a one-time acw sign-in link.",
    ),
  component: OneTimeTokenRoute,
});

function OneTimeTokenRoute() {
  const search = Route.useSearch();
  return (
    <OneTimeTokenPage token={search().token} redirect={search().redirect} />
  );
}
