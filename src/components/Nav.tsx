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
  nearestEquivalentAngle,
  nearestNavItem,
  navItemForPath,
  navItems,
  navTitleForPath,
} from "../lib/nav";
import { accountQuery } from "../lib/queries";
import AppLink from "./AppLink";

const THEME_KEY = "acw-theme";

function applyTheme(light: boolean) {
  const root = document.documentElement;
  root.classList.toggle("light-mode", light);
  root.classList.toggle("dark-mode", !light);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", light ? "#ffffff" : "#000000");
}

function toggleTheme(event: MouseEvent) {
  const root = document.documentElement;
  const nextLight = !root.classList.contains("light-mode");
  try {
    localStorage.setItem(THEME_KEY, nextLight ? "light" : "dark");
  } catch {
    // Private-mode storage failures shouldn't block the toggle.
  }

  // The theme reveal grows from the square toggle that was pressed. The
  // coordinates are read by the ::view-transition-new(root) clip-path in CSS.
  const target = event.currentTarget;
  const rect =
    target instanceof Element ? target.getBoundingClientRect() : null;
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
  root.style.setProperty("--vt-x", `${Math.round(x)}px`);
  root.style.setProperty("--vt-y", `${Math.round(y)}px`);

  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (document.startViewTransition && !prefersReducedMotion) {
    root.classList.add("is-theme-transition");
    const cleanup = () => root.classList.remove("is-theme-transition");
    const transition = document.startViewTransition(() => applyTheme(nextLight));
    void transition.finished.then(cleanup, cleanup);
  } else {
    applyTheme(nextLight);
  }
}

function SquareIcon() {
  return (
    <svg width="13" height="14" viewBox="0 0 13 14" fill="none" aria-hidden="true">
      <rect x="0" y="0.2" width="12.8" height="12.8" fill="currentColor" />
    </svg>
  );
}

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

function StarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </svg>
  );
}

export default function Nav() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const pathname = createMemo(() => location().pathname);
  const activeItem = createMemo(() => navItemForPath(pathname()));
  const toolbarTitle = createMemo(() => navTitleForPath(pathname()));
  const signedIn = createMemo(() => Boolean(account.data));
  const authRedirect = createMemo(() => {
    const path = pathname();
    return path === "/login" || path === "/signup" ? undefined : path;
  });

  const [rotation, setRotation] = createSignal(90);
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [panel, setPanel] = createSignal<"menu" | "info">("menu");
  const [dragging, setDragging] = createSignal(false);
  // The dialog body is not hydrated until it is first needed (hover/focus of
  // the toggle pre-mounts it, click mounts synchronously before showModal).
  const [drawerMounted, setDrawerMounted] = createSignal(false);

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
    try {
      const { authClient } = await import("../lib/auth-client");
      await authClient.signOut();
      queryClient.removeQueries({ queryKey: ["account"] });
      queryClient.setQueryData(accountQuery().queryKey, null);
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      closeDrawer();
      navigate({ to: "/" });
    } catch (cause) {
      console.error("sign out failed", cause);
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
    const { item, angle } = nearestNavItem(rotation());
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
          to="/"
          class="site-mark"
          aria-label="acw home"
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
              <For each={navItems}>
                {(item) => (
                  <AppLink
                    to={item.to}
                    class="nav-label caps"
                    style={{ transform: `rotate(${item.slot}deg)` }}
                    activeOptions={{ exact: item.to === "/" }}
                    onClick={() => closeDrawer()}
                  >
                    {item.label}
                  </AppLink>
                )}
              </For>
            </div>

            <button
              class="nav-info-button"
              type="button"
              onClick={() => setPanel("info")}
            >
              <span aria-hidden="true">i</span>
              <span class="sr-only">Info</span>
            </button>
          </div>

          <div class="drawer-links">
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
          </div>

          <div class="drawer-auth">
            <Show
              when={signedIn()}
              fallback={
                <>
                  <AppLink
                    to="/login"
                    search={{ redirect: authRedirect() }}
                    class="caps"
                    onClick={closeDrawer}
                  >
                    Sign in
                  </AppLink>
                  <AppLink
                    to="/signup"
                    search={{ redirect: authRedirect() }}
                    class="drawer-auth-primary caps"
                    onClick={closeDrawer}
                  >
                    Sign up
                  </AppLink>
                </>
              }
            >
              <AppLink
                to="/account"
                search={{
                  verified: undefined,
                  error: undefined,
                  emailChanged: undefined,
                }}
                class="caps"
                onClick={closeDrawer}
              >
                Account
              </AppLink>
              <button
                type="button"
                class="drawer-auth-primary caps"
                onClick={handleSignOut}
              >
                Sign out
              </button>
            </Show>
          </div>

          <footer class="drawer-footer">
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
              <AppLink to="/who" onClick={closeDrawer}>
                Who is ACW
              </AppLink>
            </p>
          </div>
          </aside>
        </Show>
      </dialog>
    </>
  );
}
