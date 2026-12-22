import { createMemo, omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  useRouter,
  type LinkComponentProps,
} from "@tanstack/solid-router";

type AppLinkProps = Omit<LinkComponentProps<"a">, "to"> & {
  /**
   * TanStack's typed route union, widened with `(string & {})` so
   * runtime-built hrefs (site-index entries, dashHref results) are legal.
   * The literal union keeps autocomplete and checking for every static call
   * site; dynamic hrefs were never type-checkable.
   */
  to: LinkComponentProps<"a">["to"] | (string & {});
};

const LOCAL_KEYS = [
  "to",
  "from",
  "params",
  "search",
  "hash",
  "state",
  "mask",
  "replace",
  "reloadDocument",
  "resetScroll",
  "hashScrollIntoView",
  "viewTransition",
  "ignoreBlocker",
  "startTransition",
  "unsafeRelative",
  "activeOptions",
  "activeProps",
  "inactiveProps",
  "preload",
  "preloadDelay",
  "preloadIntentProximity",
  "disabled",
  "onClick",
  "class",
  "children",
] as const;

function isExternalTo(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.startsWith("/") &&
    !value.startsWith(".") &&
    /^[a-z][a-z0-9+.-]*:/i.test(value)
  );
}

function callHandler(handler: unknown, event: MouseEvent) {
  if (typeof handler === "function") {
    handler(event);
  } else if (Array.isArray(handler)) {
    const [fn, data] = handler as [
      (data: unknown, event: MouseEvent) => void,
      unknown,
    ];
    fn(data, event);
  }
}

function navigationOptions(local: Record<string, unknown>) {
  return {
    to: local.to,
    from: local.from,
    params: local.params,
    search: local.search,
    hash: local.hash,
    state: local.state,
    mask: local.mask,
    unsafeRelative: local.unsafeRelative,
  } as Record<string, unknown>;
}

/**
 * A small, hydration-friendly replacement for TanStack's <Link>.
 *
 * The router still owns routing, loaders, query caching, view transitions,
 * preloading, and history — this only renders a real <a href> and calls
 * router.navigate on plain clicks. Compared with the full Link it creates one
 * memo instead of several memos, effects, refs, and intersection observers
 * per link, which keeps the initial hydration task small on list-heavy pages.
 */
export default function AppLink(props: AppLinkProps) {
  const router = useRouter();
  const local = props as Record<string, unknown>;
  const rest = omit(props, ...LOCAL_KEYS) as JSX.AnchorHTMLAttributes<HTMLAnchorElement>;

  const external = () => isExternalTo(local.to);

  const href = createMemo(() => {
    const to = local.to;
    if (isExternalTo(to)) return to;
    if (typeof to !== "string" && typeof to !== "object") return undefined;
    const built = router.buildLocation(navigationOptions(local) as never);
    const shown = built.maskedLocation ?? built;
    if (shown.external) return shown.publicHref;
    return router.history.createHref(shown.publicHref) || "/";
  });

  const active = createMemo(() => {
    const activeOptions = local.activeOptions as
      | {
          exact?: boolean;
          includeSearch?: boolean;
          includeHash?: boolean;
        }
      | undefined;
    if (!activeOptions) return false;
    const to = local.to;
    if (isExternalTo(to)) return false;
    const built = router.buildLocation(navigationOptions(local) as never);
    const current = router.stores.location.get();
    const normalize = (path: string) =>
      path.length > 1 ? path.replace(/\/+$/, "") : path;
    const currentPath = normalize(current.pathname);
    const nextPath = normalize(built.pathname);
    const pathMatches = activeOptions.exact
      ? currentPath === nextPath
      : currentPath === nextPath ||
        (currentPath.startsWith(nextPath) &&
          currentPath[nextPath.length] === "/");
    if (!pathMatches) return false;
    if (activeOptions.includeSearch ?? true) {
      if (JSON.stringify(current.search) !== JSON.stringify(built.search)) {
        return false;
      }
    }
    if (activeOptions.includeHash && current.hash !== built.hash) return false;
    return true;
  });

  const className = () => {
    const base = typeof local.class === "string" ? local.class : "";
    return active() ? (base ? `${base} active` : "active") : base || undefined;
  };

  function preload() {
    if (local.disabled || local.reloadDocument || external()) return;
    const strategy = local.preload ?? router.options.defaultPreload;
    if (strategy !== "intent" && strategy !== "render") return;
    const to = local.to;
    if (typeof to !== "string" && typeof to !== "object") return;
    void Promise.resolve(router.preloadRoute(navigationOptions(local) as never)).catch(
      () => undefined,
    );
  }

  function handleClick(event: MouseEvent) {
    callHandler(local.onClick, event);
    if (event.defaultPrevented) return;
    if (local.disabled || local.reloadDocument || external()) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const anchor = event.currentTarget as HTMLAnchorElement;
    const target = anchor.getAttribute("target");
    if (target && target !== "_self") return;
    if (anchor.getAttribute("download") !== null) return;
    event.preventDefault();
    void router.navigate({
      ...navigationOptions(local),
      replace: local.replace,
      resetScroll: local.resetScroll,
      hashScrollIntoView: local.hashScrollIntoView,
      viewTransition: local.viewTransition,
      ignoreBlocker: local.ignoreBlocker,
      startTransition: local.startTransition,
    } as never);
  }

  const children = () =>
    typeof local.children === "function"
      ? (local.children as (state: { isActive: boolean }) => JSX.Element)({
          isActive: active(),
        })
      : (local.children as JSX.Element);

  return (
    <a
      {...rest}
      href={local.disabled ? undefined : href()}
      class={className()}
      role={local.disabled ? "link" : undefined}
      aria-disabled={local.disabled ? "true" : undefined}
      data-status={active() ? "active" : undefined}
      aria-current={active() ? "page" : undefined}
      onClick={handleClick}
      onPointerEnter={preload}
      onFocus={preload}
    >
      {children()}
    </a>
  );
}
