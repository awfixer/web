import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import RouteStyles from "../lib/route-styles";
import shopCss from "../styles/shop.css?raw";

export const Route = createFileRoute("/things")({
  component: ShopLayout,
});

function ShopLayout() {
  return (
    <>
      <RouteStyles id="shop" css={shopCss} />
      <AppOutlet />
    </>
  );
}
