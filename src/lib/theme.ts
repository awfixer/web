// Shared theme toggle behavior for the site nav, dashboard nav, and the
// minimal auth shell. Mirrors src/theme.js (the pre-paint bootstrap).
const THEME_KEY = "acw-theme";

export function applyTheme(light: boolean) {
  const root = document.documentElement;
  root.classList.toggle("light-mode", light);
  root.classList.toggle("dark-mode", !light);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", light ? "#ffffff" : "#000000");
}

export function toggleTheme(event: MouseEvent) {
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
