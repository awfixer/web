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

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirect(search.redirect),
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
