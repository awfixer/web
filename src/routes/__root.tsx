import { createRootRouteWithContext } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import ClientHead from "../components/ClientHead";
import ServerHead from "../components/ServerHead";
import Nav from "../components/Nav";
import { pageHead } from "../lib/meta";
import { accountQuery } from "../lib/queries";
import type { RouterContext } from "../router";

// The root route: the site-wide navigation plus the matched route inside
// <AppOutlet />. Declaring the RouterContext type here is what types `context` in
// every loader below. On the server <ServerHead /> registers the matched
// routes' title/description; on the client the lightweight <ClientHead /> keeps
// them in sync without hydrating Solid's head registry.
export const Route = createRootRouteWithContext<RouterContext>()({
  head: () =>
    pageHead(
      "acw",
      "acw — austin's corner of the internet. things made for the love of the game, logged places, noise, and the shop.",
    ),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(accountQuery());
  },
  component: () => (
    <>
      {import.meta.env.SSR ? <ServerHead /> : <ClientHead />}
      <Nav />
      <AppOutlet />
    </>
  ),
});
