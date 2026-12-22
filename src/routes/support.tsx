import { createFileRoute, redirect } from "@tanstack/solid-router";

import SupportPage from "../components/SupportPage";
import { pageHead } from "../lib/meta";
import { accountQuery, prefetch, supportTicketsQuery } from "../lib/queries";

export const Route = createFileRoute("/support")({
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) {
      throw redirect({
        to: "/login",
        search: { redirect: "/support" },
      });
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
