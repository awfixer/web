import { For, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import { formatMoney } from "../lib/money";
import { shopSearchQuery } from "../lib/queries";
import AppLink from "./AppLink";

export default function ShopSearchResults(props: { query: string }) {
  const search = useQuery(() => shopSearchQuery(props.query));
  const result = createMemo(() => search.data);

  return (
    <Show when={result()}>
      {(current) => (
        <Show
          when={!current().error}
          fallback={
            <p class="shop-error shop-error-block" role="alert">
              {current().error}
            </p>
          }
        >
          <Show
            when={current().hits.length > 0}
            fallback={
              <p class="shop-status">
                No products match “{props.query}”.
              </p>
            }
          >
            <p class="shop-search-summary caps" role="status">
              {current().count ?? current().hits.length} result
              {(current().count ?? current().hits.length) === 1 ? "" : "s"} for
              “{current().query}”
            </p>
            <ul class="shop-grid">
              <For each={current().hits}>
                {(hit) => (
                  <li>
                    <article class="shop-card shop-search-card">
                      <AppLink
                        to="/things/item/$handle"
                        params={{ handle: hit.handle }}
                        class="shop-card-media"
                        aria-label={`View ${hit.title}`}
                      >
                        <Show
                          when={hit.thumbnail}
                          fallback={
                            <span class="shop-card-placeholder">acw</span>
                          }
                        >
                          {(src) => (
                            <img
                              src={src()}
                              alt={hit.title}
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                        </Show>
                      </AppLink>
                      <div class="shop-card-body">
                        <div class="shop-card-head">
                          <div class="shop-card-title">
                            <h2>
                              <AppLink
                                to="/things/item/$handle"
                                params={{ handle: hit.handle }}
                                class="shop-card-title-link"
                              >
                                {hit.title}
                              </AppLink>
                            </h2>
                            <Show when={hit.isTestItem}>
                              <span class="shop-test-badge caps">
                                Test item
                              </span>
                            </Show>
                          </div>
                          <span class="shop-price">
                            <Show
                              when={hit.amount != null}
                              fallback="—"
                            >
                              {formatMoney(hit.amount!, hit.currencyCode)}
                            </Show>
                          </span>
                        </div>
                        <Show when={hit.description}>
                          {(description) => (
                            <p class="shop-card-desc">{description()}</p>
                          )}
                        </Show>
                        <Show
                          when={
                            hit.categories.length > 0 ||
                            hit.optionValues.length > 0
                          }
                        >
                          <div class="shop-search-meta">
                            <For each={hit.categories}>
                              {(category) => (
                                <span class="place-badge caps">{category}</span>
                              )}
                            </For>
                            <Show when={hit.optionValues.length > 0}>
                              <span class="shop-search-options">
                                {hit.optionValues.slice(0, 4).join(" · ")}
                              </span>
                            </Show>
                          </div>
                        </Show>
                        <div class="shop-card-actions">
                          <AppLink
                            to="/things/item/$handle"
                            params={{ handle: hit.handle }}
                            class="shop-add shop-add-link"
                          >
                            View item
                          </AppLink>
                        </div>
                      </div>
                    </article>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      )}
    </Show>
  );
}
