import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  flush,
} from "solid-js";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { useLocation, useNavigate } from "@tanstack/solid-router";

import {
  dashNavItemForPath,
  dashNavItems,
  dashTitleForPath,
  nearestEquivalentAngle,
  nearestNavItem,
  navItemForPath,
  navItems,
  navTitleForPath,
} from "../lib/nav";
import {
  dashHref,
  loginHref,
  siteHref,
  signupHref,
} from "../lib/hosts";
import { currentHostname, currentPublicUrl } from "../lib/runtime-url";
import { captureException } from "../lib/betterstack-client";
import { toggleTheme } from "../lib/theme";
import { accountQuery } from "../lib/queries";
import AppLink from "./AppLink";
import { SquareIcon, StarIcon } from "./Arrow";

function DotsIcon() {
  return (
    <svg width="18" height="4" viewBox="0 0 18 4" fill="none" aria-hidden="true">
      <circle cx="8.575" cy="1.75" r="1.75" fill="currentColor" />
      <circle cx="15.401" cy="1.75" r="1.75" fill="currentColor" />
      <circle cx="1.75" cy="1.75" r="1.75" fill="currentColor" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <path
        d="M12.05 1.4 10.65 0 6.02 4.62 1.4 0 0 1.4l4.62 4.62L0 10.65l1.4 1.4 4.62-4.62 4.63 4.62 1.4-1.4-4.62-4.63L12.05 1.4Z"
        fill="currentColor"
      />
    </svg>
  );
}

export default function Nav(props: { variant?: "site" | "dash" } = {}) {
  const variant = () => props.variant ?? "site";
  const isDash = () => variant() === "dash";
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const pathname = createMemo(() => location().pathname);
  const items = createMemo(() => (isDash() ? dashNavItems : navItems));
  const activeItem = createMemo(() =>
    isDash() ? dashNavItemForPath(pathname()) : navItemForPath(pathname()),
  );
  const toolbarTitle = createMemo(() =>
    isDash() ? dashTitleForPath(pathname()) : navTitleForPath(pathname()),
  );
  const signedIn = createMemo(() => Boolean(account.data));
  const authRedirect = createMemo(() => {
    const current = location();
    if (
      current.pathname === "/" ||
      current.pathname === "/login" ||
      current.pathname === "/signup"
    ) {
      return undefined;
    }
    return currentPublicUrl();
  });

  const [rotation, setRotation] = createSignal(90);
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [panel, setPanel] = createSignal<"menu" | "info">("menu");
  const [dragging, setDragging] = createSignal(false);
  // The dialog body is not hydrated until it is first needed (hover/focus of
  // the toggle pre-mounts it, click mounts synchronously before showModal).
  const [drawerMounted, setDrawerMounted] = createSignal(false);
  const [signOutError, setSignOutError] = createSignal(false);

  let dialog: HTMLDialogElement | undefined;
  let wheel: HTMLDivElement | undefined;

  let dragPointerId: number | null = null;
  let dragActive = false;
  let dragLastAngle = 0;
  let dragStartX = 0;
  let dragStartY = 0;

  // Keep the active label on the left-hand indicator whenever the route changes.
  createEffect(
    () => activeItem()?.angle ?? 90,
    (target) => {
      setRotation((current) => nearestEquivalentAngle(current, target));
    },
  );

  // Focus follows the drawer panels: entering the info pane moves focus to
  // its close button (the info button just went inert), and returning to the
  // menu restores focus to the info button so keyboard users keep their place.
  let infoToggleButton: HTMLButtonElement | undefined;
  let infoCloseButton: HTMLButtonElement | undefined;
  let previousPanel: "menu" | "info" | null = null;
  createEffect(
    () => panel(),
    (next) => {
      if (next === "info") {
        infoCloseButton?.focus();
      } else if (previousPanel === "info" && drawerOpen()) {
        infoToggleButton?.focus();
      }
      previousPanel = next;
    },
    { defer: true },
  );

  function mountDrawer() {
    if (!drawerMounted()) setDrawerMounted(true);
  }

  function openDrawer() {
    if (!dialog) return;
    setPanel("menu");
    if (!drawerMounted()) {
      setDrawerMounted(true);
      flush();
    }
    if (!dialog.open) dialog.showModal();
    setDrawerOpen(true);
  }

  function closeDrawer() {
    if (dialog?.open) dialog.close();
    setDrawerOpen(false);
    setPanel("menu");
  }

  async function handleSignOut() {
    setSignOutError(false);
    try {
      const { authClient } = await import("../lib/auth-client");
      await authClient.signOut();
      queryClient.removeQueries({ queryKey: ["account"] });
      queryClient.setQueryData(accountQuery().queryKey, null);
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      closeDrawer();
      if (isDash()) {
        window.location.assign(siteHref("/", currentHostname()));
      } else {
        navigate({ to: "/" });
      }
    } catch (cause) {
      // Say what failed instead of leaving the drawer open, silent.
      console.error("sign out failed", cause);
      captureException(cause, {
        tags: { area: "auth", operation: "signOut" },
      });
      setSignOutError(true);
    }
  }

  function handleDialogClosed() {
    setDrawerOpen(false);
    setPanel("menu");
    dragPointerId = null;
    dragActive = false;
    setDragging(false);
  }

  function getPointerAngle(clientX: number, clientY: number) {
    if (!wheel) return null;
    const rect = wheel.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest("a, button")) return;
    const angle = getPointerAngle(event.clientX, event.clientY);
    if (angle === null) return;

    dragPointerId = event.pointerId;
    dragActive = false;
    dragLastAngle = angle;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    if (dragPointerId !== event.pointerId) return;
    if (!dragActive) {
      const dx = event.clientX - dragStartX;
      const dy = event.clientY - dragStartY;
      if (dx * dx + dy * dy < 16) return;
      dragActive = true;
      setDragging(true);
    }
    const angle = getPointerAngle(event.clientX, event.clientY);
    if (angle === null) return;
    let delta = angle - dragLastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    dragLastAngle = angle;
    setRotation((current) => current + delta);
  }

  function finishDrag(event: PointerEvent, cancelled: boolean) {
    if (dragPointerId !== event.pointerId) return;
    const currentTarget = event.currentTarget as HTMLDivElement;
    if (currentTarget.hasPointerCapture(event.pointerId)) {
      currentTarget.releasePointerCapture(event.pointerId);
    }
    const wasDragging = dragActive;
    dragPointerId = null;
    dragActive = false;
    if (!wasDragging) return;
    if (cancelled) {
      setDragging(false);
      return;
    }

    flush();
    const { item, angle } = nearestNavItem(rotation(), items());
    setDragging(false);
    setRotation(angle);
    navigate({ to: item.to });
    closeDrawer();
  }

  function onPointerUp(event: PointerEvent) {
    finishDrag(event, false);
  }

  function onPointerCancel(event: PointerEvent) {
    finishDrag(event, true);
  }

  return (
    <>
      <header>
        <AppLink
          to={isDash() ? "/dash" : "/"}
          class="site-mark"
          aria-label={isDash() ? "Dashboard overview" : "acw home"}
          activeOptions={{ exact: true }}
        >
          acw
        </AppLink>

        <div class={["toolbar", { "is-hidden": drawerOpen() }]}>
          <button
            class="toolbar-square"
            type="button"
            onClick={toggleTheme}
          >
            <SquareIcon />
            <span class="sr-only">Toggle dark mode</span>
          </button>
          <button
            class="toolbar-toggle"
            type="button"
            onClick={openDrawer}
            onPointerEnter={mountDrawer}
            onFocus={mountDrawer}
            aria-label={`Open menu — ${toolbarTitle()}`}
            aria-haspopup="dialog"
            aria-controls="site-nav-dialog"
            aria-expanded={drawerOpen() ? "true" : "false"}
          >
            <span class="toolbar-label caps etec">{toolbarTitle()}</span>
            <span class="toolbar-dots" aria-hidden="true">
              <DotsIcon />
            </span>
          </button>
        </div>
      </header>

      <dialog
        id="site-nav-dialog"
        class={["nav-dialog", { "is-info": panel() === "info" }]}
        aria-label="Navigation menu"
        closedby="any"
        ref={(el) => {
          dialog = el;
        }}
        onClose={handleDialogClosed}
        onClick={(event) => {
          if (event.target === dialog) closeDrawer();
        }}
      >
        <Show when={drawerMounted()}>
          <nav class="drawer" aria-label="Main" inert={panel() === "info"}>
          <header class="drawer-header">
            <button
              class="drawer-square"
              type="button"
              onClick={toggleTheme}
            >
              <SquareIcon />
              <span class="sr-only">Toggle dark mode</span>
            </button>
            <div class="drawer-title caps etec">acw</div>
            <button class="drawer-close" type="button" onClick={closeDrawer}>
              <CloseIcon />
              <span class="sr-only">Close menu</span>
            </button>
          </header>

          <div
            class="drawer-main"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          >
            <div class="nav-circle">
              <div class="nav-circle-inner" />
              <div class="nav-indicator" />
            </div>

            <div
              class={["nav-wheel", { "is-dragging": dragging() }]}
              ref={(el) => {
                wheel = el;
              }}
              style={{ transform: `rotate(${rotation()}deg)` }}
            >
              <For each={items()}>
                {(item) => (
                  <AppLink
                    to={item.to}
                    class="nav-label caps"
                    style={{ transform: `rotate(${item.slot}deg)` }}
                    activeOptions={{ exact: item.to === "/" || item.to === "/dash" }}
                    onClick={() => closeDrawer()}
                  >
                    {item.label}
                  </AppLink>
                )}
              </For>
            </div>

            <button
              ref={infoToggleButton}
              class="nav-info-button"
              type="button"
              onClick={() => setPanel("info")}
            >
              <span aria-hidden="true">i</span>
              <span class="sr-only">Info</span>
            </button>
          </div>

          <div class="drawer-links">
            <Show
              when={isDash()}
              fallback={
                <>
                  <AppLink to="/places" class="caps" onClick={closeDrawer}>
                    Places
                  </AppLink>
                  <AppLink to="/noise" class="caps" onClick={closeDrawer}>
                    Noise
                  </AppLink>
                  <AppLink to="/pod" class="caps" onClick={closeDrawer}>
                    Pod
                  </AppLink>
                  <AppLink to="/legal" class="caps" onClick={closeDrawer}>
                    Legal
                  </AppLink>
                  <AppLink to="/support" class="caps" onClick={closeDrawer}>
                    Support
                  </AppLink>
                </>
              }
            >
              <a
                href={siteHref("/things", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Curated Consumerism
              </a>
              <a
                href={siteHref("/support", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Support
              </a>
              <a
                href={siteHref("/noise", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Noise
              </a>
              <a
                href={siteHref("/pod", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Pod
              </a>
              <a
                href={siteHref("/legal", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Legal
              </a>
            </Show>
          </div>

          <div class="drawer-auth">
            <Show
              when={signedIn()}
              fallback={
                <>
                  <a
                    href={loginHref(authRedirect(), currentHostname())}
                    class="caps"
                    onClick={closeDrawer}
                  >
                    Sign in
                  </a>
                  <a
                    href={signupHref(authRedirect(), currentHostname())}
                    class="drawer-auth-primary caps"
                    onClick={closeDrawer}
                  >
                    Sign up
                  </a>
                </>
              }
            >
              <Show when={!isDash()}>
                <a
                  href={dashHref("/", currentHostname())}
                  class="caps"
                  onClick={closeDrawer}
                >
                  Dashboard
                </a>
              </Show>
              <button
                type="button"
                class="drawer-auth-primary caps"
                onClick={handleSignOut}
              >
                Sign out
              </button>
              <Show when={signOutError()}>
                <p class="drawer-signout-error" role="alert">
                  Signing out failed. Try again.
                </p>
              </Show>
            </Show>
          </div>

          <footer class="drawer-footer">
            <Show
              when={isDash()}
              fallback={
                <>
                  <AppLink to="/who" class="caps" onClick={closeDrawer}>
                    Who
                  </AppLink>
                  <AppLink
                    to="/"
                    class="drawer-star"
                    aria-label="acw home"
                    onClick={closeDrawer}
                  >
                    <StarIcon />
                  </AppLink>
                  <AppLink to="/credits" class="caps" onClick={closeDrawer}>
                    Credits
                  </AppLink>
                </>
              }
            >
              <a
                href={siteHref("/who", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Who
              </a>
              <a
                href={siteHref("/", currentHostname())}
                class="drawer-star"
                aria-label="acw home"
                onClick={closeDrawer}
              >
                <StarIcon />
              </a>
              <a
                href={siteHref("/credits", currentHostname())}
                class="caps"
                onClick={closeDrawer}
              >
                Credits
              </a>
            </Show>
          </footer>
        </nav>

        <aside
          class="info-pane"
          aria-label="Info"
          inert={panel() !== "info"}
        >
          <header class="info-header caps">
            <span>( i )</span>
            <span>Info</span>
            <button
              ref={infoCloseButton}
              class="info-close"
              type="button"
              onClick={() => setPanel("menu")}
            >
              <CloseIcon />
              <span class="sr-only">Close info</span>
            </button>
          </header>
          <div class="info-content">
            <div class="info-heading">acw</div>
            <p class="info-text">
              i used to have more here, then my agent told me i was doing to
              much and i deleted it
            </p>
            <p class="info-text">
              <a href={siteHref("/who", currentHostname())} onClick={closeDrawer}>
                Who is ACW
              </a>
            </p>
          </div>
          </aside>
        </Show>
      </dialog>
    </>
  );
}
