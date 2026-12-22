import { For, Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import { formatNoiseDate } from "../lib/noise";
import type { LegalPageSummary } from "../lib/pages";
import { legalIndexQuery } from "../lib/queries";
import { ArrowUpRight } from "./Arrow";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import legalCss from "../styles/legal.css?raw";

function LegalRow(props: { page: LegalPageSummary; index: number }) {
  return (
    <li>
      <AppLink
        to="/legal/$slug"
        params={{ slug: props.page.slug }}
        class="legal-row"
      >
        <span class="legal-row-index">
          {String(props.index + 1).padStart(2, "0")}
        </span>
        <span class="legal-row-main">
          <span class="legal-row-title">{props.page.title}</span>
          <Show when={props.page.dek}>
            {(dek) => <span class="legal-row-dek">{dek()}</span>}
          </Show>
          <Show when={props.page.updatedAt}>
            {(updated) => (
              <span class="legal-row-meta caps">
                Updated{" "}
                <time datetime={props.page.updatedAt ?? undefined}>
                  {formatNoiseDate(updated())}
                </time>
              </span>
            )}
          </Show>
        </span>
        <span class="legal-row-arrow" aria-hidden="true">
          <ArrowUpRight />
        </span>
      </AppLink>
    </li>
  );
}

function LegalIndexContent() {
  const pagesQuery = useQuery(legalIndexQuery);
  const data = createMemo(() => pagesQuery.data);

  return (
    <Show when={data()}>
      {(current) => (
        <>
          <header class="legal-head">
            <p class="noise-kicker caps">acw / legal</p>
            <h1>Legal</h1>
            <p class="legal-intro">
              The formal documents: privacy, terms, and whatever else needs to
              be in writing.
            </p>
          </header>

          <Show
            when={current().error}
            fallback={
              <Show
                when={current().pages.length > 0}
                fallback={
                  <div class="noise-empty">
                    <p class="noise-kicker caps">Nothing on file</p>
                    <h2>No legal pages yet.</h2>
                    <p>
                      Add a legal page in the Sanity Studio and it will show up
                      here and at /legal/&lt;slug&gt;.
                    </p>
                  </div>
                }
              >
                <ul class="legal-list">
                  <For each={current().pages}>
                    {(page, index) => (
                      <LegalRow page={page} index={index()} />
                    )}
                  </For>
                </ul>
              </Show>
            }
          >
            {(message) => (
              <p class="account-alert account-alert-error" role="alert">
                {message()}
              </p>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

export default function LegalIndexPage() {
  return (
    <main class="legal-page">
      <RouteStyles id="legal" css={legalCss} />
      <Loading fallback={<p class="shop-status">Loading legal pages…</p>}>
        <LegalIndexContent />
      </Loading>
    </main>
  );
}
