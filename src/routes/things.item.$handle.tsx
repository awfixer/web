import { createFileRoute } from "@tanstack/solid-router";

import ShopItemPage from "../components/ShopItemPage";
import { pageHead } from "../lib/meta";
import { prefetch, shopProductQuery } from "../lib/queries";

export const Route = createFileRoute("/things/item/$handle")({
  loader: ({ context, params }) => {
    prefetch(context.queryClient, shopProductQuery(params.handle));
  },
  head: () =>
    pageHead(
      "Curated Consumerism item - acw",
      "An item from Curated Consumerism.",
    ),
  component: ShopItemRoute,
});

function ShopItemRoute() {
  const params = Route.useParams();
  return <ShopItemPage handle={params().handle} />;
}
