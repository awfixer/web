import { Show } from "solid-js";
import {
  createRootRouteWithContext,
  redirect,
  useLocation,
} from "@tanstack/solid-router";
import { Errored } from "solid-js";

import AppLink from "../components/AppLink";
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
    // The public verification flow manages its own state and must stay
    // reachable for signed-in accounts that are still pending MFA.
    if (surfaceForHost(currentHostname()) === "verify") return;
    if (location.pathname === "/verify" || location.pathname.startsWith("/verify/")) {
      return;
    }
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
    surface() === "accounts" ||
    surface() === "verify" ||
    isAuthPath(pathname()) ||
    pathname() === "/verify" ||
    pathname().startsWith("/verify/");
  const isDashSurface = () =>
    surface() === "dash" ||
    pathname() === "/dash" ||
    pathname().startsWith("/dash/");

  return (
    <>
      {import.meta.env.SSR ? <ServerHead /> : <ClientHead />}
      <Show
        when={!isAuthSurface()}
        fallback={<AuthChrome label={surface() === "verify" ? "verify" : "accounts"} />}
      >
        <Show when={isDashSurface()} fallback={<Nav />}>
          <Nav variant="dash" />
        </Show>
      </Show>
      {/* Client-side route errors (a failed query, a thrown loader) would
          otherwise unmount the app into a blank page after hydration. The
          boundary keeps the chrome alive and heals on reset/navigation. */}
      <Errored fallback={RouteErrorFallback}>
        <AppOutlet />
      </Errored>
    </>
  );
}

function RouteErrorFallback(err: () => unknown, reset: () => void) {
  return (
    <main class="doc-page">
      <div class="doc-rail caps" aria-hidden="true">
        <span>acw</span>
        <span>error</span>
      </div>
      <article class="doc-article">
        <header class="doc-header">
          <p class="doc-kicker caps">Route error</p>
          <h1>Something broke here</h1>
        </header>
        <p class="doc-note" role="alert">
          This page failed to render. Try again; if it keeps failing, the
          problem is ours to fix.
          {import.meta.env.DEV ? ` — ${String(err())}` : ""}
        </p>
        <p class="route-error-actions">
          <button type="button" onClick={reset}>
            Try again
          </button>
          <AppLink to="/">Home</AppLink>
        </p>
      </article>
    </main>
  );
}
