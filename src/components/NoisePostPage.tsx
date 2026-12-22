import { For, Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import {
  formatNoiseDate,
  sanityImageUrl,
  type NoisePost,
} from "../lib/noise";
import { noisePostQuery } from "../lib/queries";
import { ArrowLeft } from "./Arrow";
import NoiseBlocks from "./NoiseBlocks";
import NoiseGate from "./NoiseGate";
import AppLink from "./AppLink";

function NoiseArticle(props: { post: NoisePost }) {
  const cover = () => sanityImageUrl(props.post.coverImageUrl, 1800);

  return (
    <>
      <div class="read-progress" aria-hidden="true" />
      <article class="noise-article">
        <header class="noise-article-header">
        <p class="noise-kicker caps">
          {props.post.kicker || "Noise"}
          <Show when={props.post.sponsored}>
            <span class="noise-sponsored-flag"> / Sponsored</span>
          </Show>
        </p>
        <h1>{props.post.title}</h1>
        <Show when={props.post.dek}>
          {(dek) => <p class="noise-article-dek">{dek()}</p>}
        </Show>
        <div class="noise-article-meta caps">
          <span>{props.post.author || "acw"}</span>
          <Show when={formatNoiseDate(props.post.publishedAt)}>
            {(date) => (
              <time datetime={props.post.publishedAt ?? undefined}>
                {date()}
              </time>
            )}
          </Show>
          <For each={props.post.tags ?? []}>
            {(tag) => <span class="noise-tag">#{tag}</span>}
          </For>
        </div>
      </header>

      <Show when={cover()}>
        {(src) => (
          <figure class="noise-article-cover">
            <img
              src={src()}
              alt={props.post.title}
              width={props.post.coverImageWidth ?? undefined}
              height={props.post.coverImageHeight ?? undefined}
              loading="eager"
              fetchpriority="high"
              decoding="async"
            />
          </figure>
        )}
      </Show>

      <div class="noise-article-body">
        <NoiseBlocks blocks={props.post.body ?? []} />
      </div>

      <footer class="noise-article-foot">
        <AppLink to="/noise" class="noise-back caps">
          <ArrowLeft /> Back to Noise
        </AppLink>
      </footer>
    </article>
    </>
  );
}

function NoisePostContent(props: { slug: string }) {
  const postQuery = useQuery(() => noisePostQuery(props.slug));
  const data = createMemo(() => postQuery.data);

  return (
    <Show when={data()}>
      {(current) => (
        <>
          <div class="noise-post-top">
            <AppLink to="/noise" class="noise-back caps">
              <ArrowLeft /> Noise
            </AppLink>
            <span class="noise-kicker caps">
              {current().settings.title || "Noise"}
            </span>
          </div>

          <Show
            when={current().gated}
            fallback={
              <Show
                when={current().error}
                fallback={
                  <Show
                    when={current().post}
                    fallback={
                      <div class="noise-empty">
                        <p class="noise-kicker caps">404</p>
                        <h1>Not found.</h1>
                        <p>
                          That dispatch is not here.{" "}
                          <AppLink to="/noise">Back to Noise</AppLink>.
                        </p>
                      </div>
                    }
                  >
                    {(post) => <NoiseArticle post={post()} />}
                  </Show>
                }
              >
                {(message) => (
                  <div class="noise-empty" role="alert">
                    <p class="noise-kicker caps">Error</p>
                    <h1>Noise could not be loaded.</h1>
                    <p>{message()}</p>
                  </div>
                )}
              </Show>
            }
          >
            <NoiseGate
              message={current().loginGateMessage}
              redirect={`/noise/${props.slug}`}
              headingLevel={1}
            />
          </Show>
        </>
      )}
    </Show>
  );
}

export default function NoisePostPage(props: { slug: string }) {
  return (
    <main class="noise-page noise-post-page">
      <Loading fallback={<p class="shop-status">Loading dispatch…</p>}>
        <NoisePostContent slug={props.slug} />
      </Loading>
    </main>
  );
}
