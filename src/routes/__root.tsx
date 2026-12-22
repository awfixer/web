import {
  createRootRouteWithContext,
  redirect,
} from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import ClientHead from "../components/ClientHead";
import ServerHead from "../components/ServerHead";
import Nav from "../components/Nav";
import { pageHead, SITE_DESCRIPTION } from "../lib/meta";
import { accountQuery } from "../lib/queries";
import type { RouterContext } from "../router";

// The root route: the site-wide navigation plus the matched route inside
// <AppOutlet />. Declaring the RouterContext type here is what types `context` in
// every loader below. On the server <ServerHead /> registers the matched
// routes' title/description; on the client the lightweight <ClientHead /> keeps
// them in sync without hydrating Solid's head registry.
export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => pageHead("acw", SITE_DESCRIPTION),
  beforeLoad: async ({ context, location }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) return;
    if (location.pathname === "/mfa") return;
    if (!account.mfaVerified) {
      throw redirect({
        to: "/mfa",
        search: { redirect: location.href, verified: undefined },
      });
    }
  },
  component: () => (
    <>
      {import.meta.env.SSR ? <ServerHead /> : <ClientHead />}
      <Nav />
      <AppOutlet />
    </>
  ),
});
