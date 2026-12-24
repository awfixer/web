import { createFileRoute } from "@tanstack/solid-router";

import ShopPage from "../components/ShopPage";
import { pageHead } from "../lib/meta";
import { prefetch, shopCatalogQuery } from "../lib/queries";

export const Route = createFileRoute("/things/")({
  loader: ({ context }) => {
    prefetch(context.queryClient, shopCatalogQuery());
  },
  head: () =>
    pageHead(
      "Curated Consumerism - acw",
      "curated consumerism from the acw workshop, fulfilled by Medusa. sign in to keep a cart tied to your account.",
    ),
  component: ShopPage,
});
