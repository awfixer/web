import { createFileRoute } from "@tanstack/solid-router";

import LegalDocumentPage from "../components/LegalDocumentPage";
import { pageHead } from "../lib/meta";
import { legalPageQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/legal/$slug")({
  loader: ({ context, params }) => {
    prefetch(context.queryClient, legalPageQuery(params.slug));
  },
  head: () =>
    pageHead(
      "Legal - acw",
      "A legal document for acw.rest: privacy, terms, and the fine print.",
    ),
  component: LegalDocumentRoute,
});

function LegalDocumentRoute() {
  const params = Route.useParams();
  return <LegalDocumentPage slug={params().slug} />;
}
