import type { ParentProps } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/solid-router";

/**
 * Renders a component inside a real, lightweight TanStack router so tests
 * exercise links (hrefs, active state, navigation) without mounting the app.
 */
export function createTestRouter(initialPath = "/") {
  const rootRoute = createRootRoute({ component: () => null });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => null,
  });
  const doohickeysRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/doohickeys",
    component: () => null,
  });
  const thingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/things",
    component: () => null,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([
      indexRoute,
      doohickeysRoute,
      thingsRoute,
    ]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

export function TestRouter(
  props: ParentProps<{ router: ReturnType<typeof createTestRouter>; children?: JSX.Element }>,
) {
  return (
    <RouterContextProvider router={props.router}>
      {() => props.children}
    </RouterContextProvider>
  );
}
