import { createFileRoute } from "@tanstack/solid-router";

import AuthPage from "../components/AuthPage";
import { pageHead } from "../lib/meta";
import { safeRedirectTarget } from "../lib/mfa";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirectTarget(search.redirect),
  }),
  head: () =>
    pageHead(
      "Sign in - acw",
      "Sign in to your acw account to manage your profile and cart.",
    ),
  component: LoginPage,
});

function LoginPage() {
  const search = Route.useSearch();
  return <AuthPage mode="login" redirect={search().redirect} />;
}
