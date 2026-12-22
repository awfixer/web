import { createFileRoute } from "@tanstack/solid-router";

import { pageHead } from "../lib/meta";
import AppLink from "../components/AppLink";
import RouteStyles from "../lib/route-styles";
import homeCss from "../styles/home.css?raw";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "acw",
      "acw — austin's corner of the internet. things made for the love of the game, logged places, noise, and the shop.",
    ),
  component: Home,
});

function Home() {
  return (
    <main class="page home">
      <RouteStyles id="home" css={homeCss} />
      <div class="home-dial" aria-hidden="true" />
      <h1>
        <a
          class="home-link"
          href="https://x.com/awfixer"
          target="_blank"
          rel="noopener noreferrer"
        >
          acw
          <span class="sr-only"> (opens in a new tab)</span>
        </a>
      </h1>
      <nav class="home-links" aria-label="Site index">
        <AppLink to="/index" class="home-links-link caps">
          Index
        </AppLink>
        <span class="home-links-sep" aria-hidden="true">
          /
        </span>
        <a class="home-links-link caps" href="/llms.txt">
          llms.txt
        </a>
      </nav>
    </main>
  );
}
