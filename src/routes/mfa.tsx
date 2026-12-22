import { createFileRoute, redirect } from "@tanstack/solid-router";

import MfaPage from "../components/MfaPage";
import { loginHref } from "../lib/hosts";
import { safeRedirectTarget } from "../lib/mfa";
import { pageHead } from "../lib/meta";
import { accountQuery } from "../lib/queries";
import {
  currentHostname,
  currentPublicPageUrl,
} from "../lib/runtime-url";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/mfa")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeRedirectTarget(search.redirect),
    verified: searchString(search.verified),
    stepup: searchString(search.stepup),
  }),
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) {
      throw redirect({
        href: loginHref(currentPublicPageUrl(), currentHostname()),
      });
    }
  },
  head: () =>
    pageHead(
      "Set up MFA - acw",
      "Set up the passkey required for multi-factor authentication on your acw account.",
    ),
  component: MfaRoute,
});

function MfaRoute() {
  const search = Route.useSearch();
  return (
    <MfaPage
      redirect={search().redirect}
      verified={search().verified}
      stepup={search().stepup}
    />
  );
}
