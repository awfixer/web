import { siteHref } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";
import { toggleTheme } from "../lib/theme";
import { SquareIcon } from "./Arrow";

/**
 * Minimal acw shell for accounts.acw.rest: the mark, a link back to the site,
 * and the theme toggle. No radial wheel on the auth surfaces.
 */
export default function AuthChrome(props: { label?: string } = {}) {
  const host = () => currentHostname();
  const label = () => props.label ?? "accounts";
  return (
    <header class="auth-chrome">
      <a
        href={siteHref("/", host())}
        class="auth-chrome-mark caps"
        aria-label="acw home"
      >
        acw
      </a>
      <nav class="auth-chrome-links caps" aria-label={label()}>
        <span class="auth-chrome-label">{label()}</span>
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
