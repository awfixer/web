import { createFileRoute } from "@tanstack/solid-router";

import MarketingPage from "../components/MarketingPage";
import { pageHead } from "../lib/meta";
import { marketingPageQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/pages/$slug")({
  loader: ({ context, params }) => {
    prefetch(context.queryClient, marketingPageQuery(params.slug));
  },
  head: () =>
    pageHead("Page - acw", "A page from acw.rest."),
  component: MarketingPageRoute,
});

function MarketingPageRoute() {
  const params = Route.useParams();
  return <MarketingPage slug={params().slug} />;
}
