import { Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import { formatNoiseDate } from "../lib/noise";
import type { LegalPage } from "../lib/pages";
import { legalPageQuery } from "../lib/queries";
import { ArrowLeft } from "./Arrow";
import NoiseBlocks from "./NoiseBlocks";
import AppLink from "./AppLink";

function LegalArticle(props: { page: LegalPage }) {
  return (
    <article class="doc-article">
      <header class="doc-header">
        <p class="noise-kicker caps">Legal</p>
        <h1>{props.page.title}</h1>
        <Show when={props.page.dek}>
          {(dek) => <p class="doc-dek">{dek()}</p>}
        </Show>
        <Show when={props.page.updatedAt}>
          {(updated) => (
            <div class="doc-meta caps">
              <span>Last updated</span>
              <time datetime={props.page.updatedAt ?? undefined}>
                {formatNoiseDate(updated())}
              </time>
            </div>
          )}
        </Show>
      </header>

      <div class="page-prose">
        <NoiseBlocks blocks={props.page.body ?? []} />
      </div>

      <footer class="doc-foot">
        <AppLink to="/legal" class="noise-back caps">
          <ArrowLeft /> Back to Legal
        </AppLink>
      </footer>
    </article>
  );
}

function LegalDocumentContent(props: { slug: string }) {
  const pageQuery = useQuery(() => legalPageQuery(props.slug));
  const data = createMemo(() => pageQuery.data);

  return (
    <Show when={data()}>
      {(current) => (
        <>
          <div class="noise-post-top">
            <AppLink to="/legal" class="noise-back caps">
              <ArrowLeft /> Legal
            </AppLink>
            <span class="noise-kicker caps">acw / legal</span>
          </div>

          <Show
            when={current().error}
            fallback={
              <Show
                when={current().page}
                fallback={
                  <div class="noise-empty">
                    <p class="noise-kicker caps">404</p>
                    <h1>Not found.</h1>
                    <p>
                      That legal page is not here.{" "}
                      <AppLink to="/legal">Back to Legal</AppLink>.
                    </p>
                  </div>
                }
              >
                {(page) => <LegalArticle page={page()} />}
              </Show>
            }
          >
            {(message) => (
              <div class="noise-empty" role="alert">
                <p class="noise-kicker caps">Error</p>
                <h1>Could not load this legal page.</h1>
                <p>{message()}</p>
              </div>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

export default function LegalDocumentPage(props: { slug: string }) {
  return (
    <main class="legal-page">
      <Loading fallback={<p class="shop-status">Loading legal page…</p>}>
        <LegalDocumentContent slug={props.slug} />
      </Loading>
    </main>
  );
}
