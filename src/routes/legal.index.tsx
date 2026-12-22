import { createFileRoute } from "@tanstack/solid-router";

import LegalIndexPage from "../components/LegalIndexPage";
import { legalIndexQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/legal/")({
  loader: ({ context }) => {
    prefetch(context.queryClient, legalIndexQuery());
  },
  head: () => ({
    meta: [
      { title: "Legal - acw" },
      {
        name: "description",
        content:
          "Privacy, terms, and other legal documents for acw.rest, managed in Sanity.",
      },
    ],
  }),
  component: LegalIndexPage,
});
