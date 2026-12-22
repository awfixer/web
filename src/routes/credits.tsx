import { createFileRoute } from "@tanstack/solid-router";

import AppLink from "../components/AppLink";
import { pageHead } from "../lib/meta";

export const Route = createFileRoute("/credits")({
  head: () =>
    pageHead(
      "Credits - acw",
      "how acw.rest is built: SolidJS and TanStack on a Cloudflare Worker, with writing by DeepSeek V4.1 Flash 1214.",
    ),
  component: CreditsPage,
});

function CreditsPage() {
  return (
    <main class="doc-page credits-page">
      <div class="doc-rail caps">
        <span>acw / credits</span>
        <span>colophon</span>
      </div>
      <article class="doc-article">
        <header class="doc-header">
          <p class="doc-kicker caps">Colophon</p>
          <h1>credits</h1>
        </header>
        <dl class="colophon">
          <div class="colophon-row">
            <dt class="caps">App</dt>
            <dd>SolidJS + TanStack</dd>
          </div>
          <div class="colophon-row">
            <dt class="caps">Hosting</dt>
            <dd>Cloudflare Worker</dd>
          </div>
          <div class="colophon-row">
            <dt class="caps">Written with</dt>
            <dd>DeepSeek V4.1 Flash 1214</dd>
          </div>
        </dl>
        <p class="doc-note">
          <AppLink to="/index">Index</AppLink> / <AppLink to="/who">Who</AppLink>{" "}
          / <a href="/llms.txt">llms.txt</a>
        </p>
      </article>
    </main>
  );
}
