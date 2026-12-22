import {
  Match,
  Show,
  Switch,
  createContext,
  createEffect,
  flush,
  onSettled,
  untrack,
  useContext,
  type Component,
} from "solid-js";
import { dynamic } from "@solidjs/web";
import {
  RouterContextProvider,
  trimPathRight,
  useRouter,
  type AnyRouteMatch,
} from "@tanstack/solid-router";

import type { createAppRouter } from "../router";

type AppRouterInstance = ReturnType<typeof createAppRouter>;
type RouteLike = {
  options: {
    component?: unknown;
    pendingComponent?: unknown;
    notFoundComponent?: unknown;
  };
};

function routeFor(router: AppRouterInstance, match: unknown): RouteLike | undefined {
  const routeId =
    (match as { routeId?: string } | undefined)?.routeId ?? "__root__";
  return (router.routesById as unknown as Record<string, RouteLike>)[routeId];
}

const OutletIndex = createContext<{ readonly next: number }>({ next: 0 });

// TanStack Router's Transitioner lives inside its framework Matches component.
// We keep the same router-core contract (startTransition acks, history
// subscription, canonical location establishment) without the per-match
// wrapper tree. Everything here uses public router APIs/stores.
function AppTransitioner() {
  const router = useRouter();
  const acks: Array<{
    expected: Array<AnyRouteMatch>;
    resolve: (value: boolean) => void;
  }> = [];
  let committed: Array<AnyRouteMatch> | undefined;

  const isCommitted = (expected: Array<AnyRouteMatch>) =>
    Boolean(
      committed &&
        committed.length === expected.length &&
        expected.every((match, index) => committed![index] === match),
    );

  const startTransition: typeof router.startTransition = (
    fn,
    expectedMatches,
  ) =>
    new Promise<boolean>((resolve) => {
      const ack = { expected: expectedMatches, resolve };
      acks.push(ack);
      fn();
      try {
        flush();
      } catch {
        // A pending transition can flush into a boundary; the ack resolves
        // when matches commit below.
      }
      const index = acks.indexOf(ack);
      if (index !== -1 && isCommitted(expectedMatches)) {
        acks.splice(index, 1);
        resolve(true);
      }
    });
  router.startTransition = startTransition;

  createEffect(
    () => router.stores.matches.get(),
    (current) => {
      committed = current;
      if (acks.length) {
        for (const ack of acks.splice(0)) {
          ack.resolve(isCommitted(ack.expected));
        }
      }
    },
  );

  onSettled(() => {
    const unsubscribe = router.history.subscribe(() => {
      queueMicrotask(() => {
        router.load().catch(console.error);
      });
    });

    router.updateLatestLocation();
    const nextLocation = router.buildLocation({
      to: router.latestLocation.pathname,
      search: true,
      params: true,
      hash: true,
      state: true,
      _includeValidateSearch: true,
    } as never);
    if (
      trimPathRight(router.latestLocation.publicHref) !==
      trimPathRight(nextLocation.publicHref)
    ) {
      router.commitLocation({
        ...nextLocation,
        replace: true,
        ignoreBlocker: true,
      } as never);
    } else {
      const resolved = router.stores.resolvedLocation.get();
      const latest = router.latestLocation as typeof router.latestLocation & {
        state?: { __TSR_key?: string };
      };
      const isResolved =
        resolved &&
        resolved.href === latest.href &&
        (resolved.state as { __TSR_key?: string } | undefined)?.__TSR_key ===
          latest.state?.__TSR_key;
      const inFlight = (router as unknown as { _tx?: unknown })._tx;
      if (!isResolved && !inFlight) {
        queueMicrotask(() => {
          router.load().catch(console.error);
        });
      }
    }
    return unsubscribe;
  });

  return null;
}

function ErrorThrow(props: { error: unknown }): never {
  throw untrack(() => props.error);
}

function PendingView(props: { index: number }) {
  const router = useRouter();
  const match = () => router.stores.matches.get()[props.index];
  const route = () => routeFor(router, match());
  const Pending = dynamic(
    () =>
      (route()?.options.pendingComponent ??
        router.options.defaultPendingComponent ??
        AppOutlet) as Component,
  );
  return <Pending />;
}

function NotFoundView(props: { index: number }) {
  const router = useRouter();
  const match = () => router.stores.matches.get()[props.index];
  const route = () => routeFor(router, match());
  const NotFound = dynamic(
    () =>
      (route()?.options.notFoundComponent ??
        router.options.defaultNotFoundComponent ??
        AppOutlet) as Component,
  );
  return <NotFound />;
}

function RouteView(props: { index: number }) {
  const router = useRouter();
  const match = () => router.stores.matches.get()[props.index];
  const route = () => routeFor(router, match());
  const View = dynamic(
    () =>
      (route()?.options.component ??
        router.options.defaultComponent ??
        AppOutlet) as Component,
  );
  return (
    <OutletIndex
      value={{
        get next() {
          return props.index + 1;
        },
      }}
    >
      <View />
    </OutletIndex>
  );
}

function MatchAt(props: { index: number }) {
  const router = useRouter();
  const match = () => router.stores.matches.get()[props.index];
  const status = () => match()?.status;
  return (
    <Show when={match()}>
      <Switch>
        <Match when={status() === "pending"}>
          <PendingView index={props.index} />
        </Match>
        <Match when={status() === "error"}>
          <ErrorThrow error={match()?.error} />
        </Match>
        <Match when={status() === "notFound"}>
          <NotFoundView index={props.index} />
        </Match>
        <Match when={status() === "success"}>
          <RouteView index={props.index} />
        </Match>
      </Switch>
    </Show>
  );
}

/** Renders the next child match in the current route's Outlet slot. */
export function AppOutlet() {
  const slot = useContext(OutletIndex);
  const router = useRouter();
  const index = () => slot.next;
  const hasChild = () => router.stores.matches.get().length > index();
  return (
    <Show
      when={hasChild()}
      fallback={index() === 1 ? <NotFoundView index={index()} /> : null}
    >
      <MatchAt index={index()} />
    </Show>
  );
}

/**
 * Slim RouterProvider replacement: keeps RouterContextProvider (context,
 * hydration match transfer, single-flight consumer), the transition/history
 * bridge, and the matched route chain, while skipping the generic per-match
 * reactive wrapper tree that dominates first-load hydration work.
 */
export default function AppRouter(props: { router: AppRouterInstance }) {
  return (
    <RouterContextProvider
      router={props.router}
      children={() => (
        <>
          <AppTransitioner />
          <MatchAt index={0} />
        </>
      )}
    />
  );
}
