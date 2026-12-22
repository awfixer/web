import { Show, createMemo } from "solid-js";
import { createFileRoute } from "@tanstack/solid-router";

import { ArrowLeft } from "../components/Arrow";
import Markdown from "../components/Markdown";
import { parseMarkdown } from "../lib/markdown";
import { pageHead } from "../lib/meta";
import { getPlace } from "../lib/places";
import AppLink from "../components/AppLink";

export const Route = createFileRoute("/places/$place")({
  head: async ({ params }) => {
    const { getPlace } = await import("../lib/places");
    const place = getPlace(params.place);
    return place
      ? pageHead(
          `${place.name} - Places - acw`,
          place.excerpt || `${place.name}, a place logged by acw.`,
        )
      : pageHead("Not found - Places - acw", "That place is not logged.");
  },
  component: PlacePage,
});

function PlacePage() {
  const params = Route.useParams();
  const place = createMemo(() => getPlace(params().place));
  const blocks = createMemo(() => {
    const current = place();
    return current ? parseMarkdown(current.body) : [];
  });

  return (
    <Show
      when={place()}
      fallback={
        <main class="doc-page">
          <div class="empty-panel">
            <p class="noise-kicker caps">404</p>
            <h1>Not found.</h1>
            <p>
              That place is not logged.{" "}
              <AppLink to="/places" class="shop-link">
                Back to Places
              </AppLink>
              .
            </p>
          </div>
        </main>
      }
    >
      {(current) => (
        <main class="doc-page place-page">
          <div class="doc-rail caps">
            <AppLink to="/places" class="back-link">
              <ArrowLeft /> Places
            </AppLink>
            <span class="place-badge caps">{current().type}</span>
          </div>
          <article class="doc-article">
            <header class="doc-header">
              <p class="doc-kicker caps">acw / places</p>
              <h1>{current().name}</h1>
            </header>
            <div class="prose">
              <Markdown blocks={blocks()} />
            </div>
            <footer class="doc-foot">
              <AppLink to="/places" class="back-link caps">
                <ArrowLeft /> Back to Places
              </AppLink>
            </footer>
          </article>
        </main>
      )}
    </Show>
  );
}
