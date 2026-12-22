import { siteHref } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";
import { toggleTheme } from "../lib/theme";

function SquareIcon() {
  return (
    <svg width="13" height="14" viewBox="0 0 13 14" fill="none" aria-hidden="true">
      <rect x="0" y="0.2" width="12.8" height="12.8" fill="currentColor" />
    </svg>
  );
}

/**
 * Minimal acw shell for accounts.acw.rest: the mark, a link back to the site,
 * and the theme toggle. No radial wheel on the auth surfaces.
 */
export default function AuthChrome() {
  const host = () => currentHostname();
  return (
    <header class="auth-chrome">
      <a
        href={siteHref("/", host())}
        class="auth-chrome-mark caps"
        aria-label="acw home"
      >
        acw
      </a>
      <nav class="auth-chrome-links caps" aria-label="Account">
        <span class="auth-chrome-label">accounts</span>
        <a href={siteHref("/", host())}>acw.rest</a>
        <button
          class="auth-chrome-theme"
          type="button"
          onClick={toggleTheme}
        >
          <SquareIcon />
          <span class="sr-only">Toggle dark mode</span>
        </button>
      </nav>
    </header>
  );
}
