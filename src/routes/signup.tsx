import { createFileRoute } from "@tanstack/solid-router";

import AuthPage from "../components/AuthPage";
import { pageHead } from "../lib/meta";
import { safeRedirectTarget } from "../lib/mfa";

export const Route = createFileRoute("/signup")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirectTarget(search.redirect),
  }),
  head: () =>
    pageHead(
      "Sign up - acw",
      "Create an acw account for the things I make.",
    ),
  component: SignupPage,
});

function SignupPage() {
  const search = Route.useSearch();
  return <AuthPage mode="signup" redirect={search().redirect} />;
}
