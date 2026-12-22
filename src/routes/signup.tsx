import { createFileRoute } from "@tanstack/solid-router";

import AuthPage from "../components/AuthPage";
import { pageHead } from "../lib/meta";

function safeRedirect(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//")
    ? value
    : undefined;
}

export const Route = createFileRoute("/signup")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirect(search.redirect),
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
