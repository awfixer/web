import { For } from "solid-js";
import { createFileRoute } from "@tanstack/solid-router";

import { ArrowUpRight } from "../components/Arrow";
import { pageHead } from "../lib/meta";
import RouteStyles from "../lib/route-styles";
import thingsCss from "../styles/things.css?raw";

interface Thing {
  title: string;
  kind: string;
  description: string;
  href: string;
  displayHref: string;
  site: string;
}

const things: Thing[] = [
  {
    title: "acwm",
    kind: "window manager",
    description:
      "a cool window manager. the repo is not updated yet — a new website is coming at acwm.dev.",
    href: "https://github.com/iresolvedllc/acwm",
    displayHref: "github.com/iresolvedllc/acwm",
    site: "acwm.dev soon",
  },
];

export const Route = createFileRoute("/doohickeys")({
  head: () =>
    pageHead(
      "ACW's doohickeys - acw",
      "doohickeys built by acw for the love of the game — acwm, a window manager.",
    ),
  component: DoohickeysPage,
});

function ThingWire() {
  return (
    <div class="thing-wire" aria-hidden="true">
      <div class="thing-wire-window thing-wire-a">
        <span class="thing-wire-chrome" />
        <span class="thing-wire-lines" />
      </div>
      <div class="thing-wire-window thing-wire-b">
        <span class="thing-wire-chrome" />
        <span class="thing-wire-lines" />
      </div>
      <div class="thing-wire-window thing-wire-c">
        <span class="thing-wire-chrome" />
        <span class="thing-wire-lines" />
      </div>
    </div>
  );
}

function DoohickeysPage() {
  return (
    <main class="things-page">
      <RouteStyles id="things" css={thingsCss} />
      <header class="things-head">
        <div>
          <p class="things-kicker caps">acw / doohickeys</p>
          <h1>ACW's doohickeys</h1>
        </div>
        <p>curated consumerism</p>
      </header>

      <ul class="things-list">
        <For each={things}>
          {(thing, index) => (
            <li>
              <a
                class="thing-link"
                href={thing.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                <article class="thing-card">
                  <ThingWire />
                  <div class="thing-copy">
                    <p class="thing-kicker caps">
                      <span>{String(index() + 1).padStart(2, "0")}</span>
                      <span>{thing.kind}</span>
                      <span>{thing.site}</span>
                    </p>
                    <h2>{thing.title}</h2>
                    <p class="thing-desc">{thing.description}</p>
                    <footer class="thing-footer">
                      <span class="thing-url">{thing.displayHref}</span>
                      <span class="thing-arrow" aria-hidden="true">
                        <ArrowUpRight />
                      </span>
                      <span class="sr-only"> (opens in a new tab)</span>
                    </footer>
                  </div>
                </article>
              </a>
            </li>
          )}
        </For>
      </ul>
    </main>
  );
}
