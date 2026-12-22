import { createFileRoute, redirect } from "@tanstack/solid-router";

import SupportPage from "../components/SupportPage";
import { loginHref, mfaHref } from "../lib/hosts";
import { pageHead } from "../lib/meta";
import { accountQuery, prefetch, supportTicketsQuery } from "../lib/queries";
import { currentHostname, currentPublicPageUrl } from "../lib/runtime-url";

export const Route = createFileRoute("/support")({
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    const host = currentHostname();
    const target = currentPublicPageUrl();
    if (!account) {
      throw redirect({ href: loginHref(target, host) });
    }
    if (!account.mfaVerified) {
      throw redirect({ href: mfaHref({ redirect: target }, host) });
    }
  },
  loader: ({ context }) => {
    prefetch(context.queryClient, supportTicketsQuery());
  },
  head: () =>
    pageHead(
      "Support - acw",
      "Open a support ticket and follow the email-backed reply thread from your acw account.",
    ),
  component: SupportPage,
});
