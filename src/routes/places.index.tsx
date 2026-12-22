import { For } from "solid-js";
import { createFileRoute } from "@tanstack/solid-router";

import { ArrowUpRight } from "../components/Arrow";
import { pageHead } from "../lib/meta";
import { places } from "../lib/places";
import AppLink from "../components/AppLink";
import RouteStyles from "../lib/route-styles";
import placesCss from "../styles/places.css?raw";

export const Route = createFileRoute("/places/")({
  head: () =>
    pageHead(
      "Places - acw",
      "places logged by acw: cities, websites, and other coordinates with notes and a type badge.",
    ),
  component: PlacesIndex,
});

function PlacesIndex() {
  return (
    <main class="places-page">
      <RouteStyles id="places" css={placesCss} />
      <header class="places-head">
        <h1>places</h1>
        <p>{places.length} logged</p>
      </header>

      <ul class="places-list">
        <For each={places}>
          {(place, index) => (
            <li>
              <AppLink
                to="/places/$place"
                params={{ place: place.slug }}
                class="place-row"
              >
                <span class="place-index">
                  {String(index() + 1).padStart(2, "0")}
                </span>
                <span class="place-info">
                  <span class="place-name">{place.name}</span>
                  <span class="place-excerpt">{place.excerpt}</span>
                </span>
                <span class="place-badge caps">{place.type}</span>
                <span class="place-arrow" aria-hidden="true">
                  <ArrowUpRight />
                </span>
              </AppLink>
            </li>
          )}
        </For>
      </ul>
    </main>
  );
}
