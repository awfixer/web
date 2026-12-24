import { Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import { formatNoiseDate, sanityImageUrl } from "../lib/noise";
import type { MarketingPage as MarketingPageData } from "../lib/pages";
import { marketingPageQuery } from "../lib/queries";
import { ArrowLeft } from "./Arrow";
import NoiseBlocks from "./NoiseBlocks";
import AppLink from "./AppLink";

function MarketingArticle(props: { page: MarketingPageData }) {
  const cover = () => sanityImageUrl(props.page.coverImageUrl, 1800);

  return (
    <article class="doc-article">
      <header class="doc-header">
        <p class="noise-kicker caps">{props.page.kicker || "Marketing"}</p>
        <h1>{props.page.title}</h1>
        <Show when={props.page.dek}>
          {(dek) => <p class="doc-dek">{dek()}</p>}
        </Show>
        <div class="doc-meta caps">
          <span>acw</span>
          <Show when={props.page.updatedAt}>
            {(updated) => (
              <span>
                Updated{" "}
                <time datetime={props.page.updatedAt ?? undefined}>
                  {formatNoiseDate(updated())}
                </time>
              </span>
            )}
          </Show>
        </div>
      </header>

      <Show when={cover()}>
        {(src) => (
          <figure class="doc-cover">
            <img
              src={src()}
              alt={props.page.coverImageAlt || props.page.title}
              width={props.page.coverImageWidth ?? undefined}
              height={props.page.coverImageHeight ?? undefined}
              loading="eager"
              fetchpriority="high"
              decoding="async"
            />
            <Show when={props.page.coverImageCaption}>
              {(caption) => <figcaption>{caption()}</figcaption>}
            </Show>
          </figure>
        )}
      </Show>

      <div class="page-prose">
        <NoiseBlocks blocks={props.page.body ?? []} />
      </div>

      <footer class="doc-foot">
        <AppLink to="/things" class="noise-back caps">
          <ArrowLeft /> Back to Shop
        </AppLink>
      </footer>
    </article>
  );
}

function MarketingContent(props: { slug: string }) {
  const pageQuery = useQuery(() => marketingPageQuery(props.slug));
  const data = createMemo(() => pageQuery.data);

  return (
    <Show when={data()}>
      {(current) => (
        <>
          <div class="noise-post-top">
            <AppLink to="/things" class="noise-back caps">
              <ArrowLeft /> Shop
            </AppLink>
            <span class="noise-kicker caps">
              {current().page?.kicker || "Pages"}
            </span>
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
                      That page is not here.{" "}
                      <AppLink to="/things">Head to the shop</AppLink>.
                    </p>
                  </div>
                }
              >
                {(page) => <MarketingArticle page={page()} />}
              </Show>
            }
          >
            {(message) => (
              <div class="noise-empty" role="alert">
                <p class="noise-kicker caps">Error</p>
                <h1>Could not load this page.</h1>
                <p>{message()}</p>
              </div>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

export default function MarketingPage(props: { slug: string }) {
  return (
    <main class="marketing-page">
      <Loading fallback={<p class="shop-status">Loading page…</p>}>
        <MarketingContent slug={props.slug} />
      </Loading>
    </main>
  );
}
