import { Show } from "solid-js";
import {
  createRootRouteWithContext,
  redirect,
  useLocation,
} from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import AuthChrome from "../components/AuthChrome";
import ClientHead from "../components/ClientHead";
import ServerHead from "../components/ServerHead";
import Nav from "../components/Nav";
import {
  isAuthPath,
  mfaHref,
  surfaceForHost,
} from "../lib/hosts";
import { pageHead, SITE_DESCRIPTION } from "../lib/meta";
import { accountQuery } from "../lib/queries";
import { currentHostname, currentPublicUrl } from "../lib/runtime-url";
import type { RouterContext } from "../router";

// The root route: host-aware chrome (site radial wheel, dashboard wheel, or
// the minimal accounts shell) plus the matched route inside <AppOutlet />.
// Declaring the RouterContext type here is what types `context` in every
// loader below. On the server <ServerHead /> registers the matched routes'
// title/description; on the client the lightweight <ClientHead /> keeps them
// in sync without hydrating Solid's head registry.
export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => pageHead("acw", SITE_DESCRIPTION),
  beforeLoad: async ({ context, location }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) return;
    if (location.pathname === "/mfa") return;
    if (!account.mfaVerified) {
      throw redirect({
        href: mfaHref(
          { redirect: currentPublicUrl() },
          currentHostname(),
        ),
      });
    }
  },
  component: RootLayout,
});

function RootLayout() {
  const location = useLocation();
  const pathname = () => location().pathname;
  const surface = () => surfaceForHost(currentHostname());
  const isAuthSurface = () =>
    surface() === "accounts" || isAuthPath(pathname());
  const isDashSurface = () =>
    surface() === "dash" ||
    pathname() === "/dash" ||
    pathname().startsWith("/dash/");

  return (
    <>
      {import.meta.env.SSR ? <ServerHead /> : <ClientHead />}
      <Show
        when={!isAuthSurface()}
        fallback={<AuthChrome />}
      >
        <Show when={isDashSurface()} fallback={<Nav />}>
          <Nav variant="dash" />
        </Show>
      </Show>
      <AppOutlet />
    </>
  );
}
