import { createFileRoute } from "@tanstack/solid-router";

import ShopItemPage from "../components/ShopItemPage";
import { pageHead } from "../lib/meta";
import { prefetch, shopProductQuery } from "../lib/queries";

export const Route = createFileRoute("/shop/item/$handle")({
  loader: ({ context, params }) => {
    prefetch(context.queryClient, shopProductQuery(params.handle));
  },
  head: () =>
    pageHead(
      "Shop item - acw",
      "An item from the acw workshop shop.",
    ),
  component: ShopItemRoute,
});

function ShopItemRoute() {
  const params = Route.useParams();
  return <ShopItemPage handle={params().handle} />;
}
