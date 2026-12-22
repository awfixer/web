import { For, Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";


import {
  formatNoiseDate,
  sanityImageUrl,
  type NoisePostSummary,
  type NoiseSettings,
} from "../lib/noise";
import { noiseHomeQuery } from "../lib/queries";
import { ArrowUpRight } from "./Arrow";
import { SponsoredLinksWidget } from "./NoiseBlocks";
import NoiseGate from "./NoiseGate";
import AppLink from "./AppLink";

function NoiseFeatured(props: { post: NoisePostSummary }) {
  const cover = () => sanityImageUrl(props.post.coverImageUrl, 1400);
  return (
    <article class="noise-featured">
      <Show when={cover()}>
        {(src) => (
          <AppLink
            to="/noise/$slug"
            params={{ slug: props.post.slug }}
            class="noise-featured-cover"
            tabindex={-1}
            aria-hidden="true"
          >
            <img
              src={src()}
              alt=""
              width={props.post.coverImageWidth ?? undefined}
              height={props.post.coverImageHeight ?? undefined}
              loading="eager"
              decoding="async"
            />
          </AppLink>
        )}
      </Show>
      <div class="noise-featured-copy">
        <div class="noise-entry-meta caps">
          <span>{props.post.kicker || "Lead dispatch"}</span>
          <Show when={props.post.sponsored}>
            <span class="noise-sponsored-flag">Sponsored</span>
          </Show>
          <Show when={props.post.membersOnly}>
            <span>Members</span>
          </Show>
        </div>
        <h2>
          <AppLink
            to="/noise/$slug"
            params={{ slug: props.post.slug }}
            class="noise-title-link"
          >
            {props.post.title}
          </AppLink>
        </h2>
        <Show when={props.post.dek}>
          {(dek) => <p class="noise-dek">{dek()}</p>}
        </Show>
        <div class="noise-entry-foot caps">
          <span>{props.post.author || "acw"}</span>
          <Show when={formatNoiseDate(props.post.publishedAt)}>
            {(date) => (
              <time datetime={props.post.publishedAt ?? undefined}>
                {date()}
              </time>
            )}
          </Show>
          <span class="noise-entry-arrow" aria-hidden="true">
            <ArrowUpRight />
          </span>
        </div>
      </div>
    </article>
  );
}

function NoisePostRow(props: { post: NoisePostSummary; index: number }) {
  return (
    <li>
      <article class="noise-row">
        <span class="noise-row-index">
          {String(props.index + 1).padStart(2, "0")}
        </span>
        <div class="noise-row-main">
          <div class="noise-entry-meta caps">
            <span>{props.post.kicker || "Dispatch"}</span>
            <Show when={props.post.sponsored}>
              <span class="noise-sponsored-flag">Sponsored</span>
            </Show>
            <Show when={props.post.membersOnly}>
              <span>Members</span>
            </Show>
            <Show when={formatNoiseDate(props.post.publishedAt)}>
              {(date) => (
                <time datetime={props.post.publishedAt ?? undefined}>
                  {date()}
                </time>
              )}
            </Show>
          </div>
          <h2>
            <AppLink
              to="/noise/$slug"
              params={{ slug: props.post.slug }}
              class="noise-title-link"
            >
              {props.post.title}
            </AppLink>
          </h2>
          <Show when={props.post.dek}>
            {(dek) => <p class="noise-row-dek">{dek()}</p>}
          </Show>
          <Show when={(props.post.tags ?? []).length > 0}>
            <div class="noise-tags">
              <For each={props.post.tags ?? []}>
                {(tag) => <span class="noise-tag caps">#{tag}</span>}
              </For>
            </div>
          </Show>
        </div>
        <AppLink
          to="/noise/$slug"
          params={{ slug: props.post.slug }}
          class="noise-row-arrow"
          aria-label={`Read ${props.post.title}`}
        >
          <ArrowUpRight />
        </AppLink>
      </article>
    </li>
  );
}

function NoiseFeed(props: {
  posts: NoisePostSummary[];
  settings: NoiseSettings;
}) {
  const featured = createMemo(
    () => props.posts.find((post) => post.featured) ?? props.posts[0],
  );
  const rest = createMemo(() => {
    const lead = featured();
    return props.posts.filter((post) => post !== lead);
  });
  const hasSponsors = createMemo(() =>
    props.settings.sponsoredLinks.some((link) => link.active !== false),
  );

  return (
    <div
      class={[
        "noise-layout",
        { "has-aside": hasSponsors() },
      ]}
    >
      <div class="noise-main">
        <Show when={featured()}>
          {(post) => <NoiseFeatured post={post()} />}
        </Show>
        <Show when={rest().length > 0}>
          <ul class="noise-list">
            <For each={rest()}>
              {(post, index) => (
                <NoisePostRow post={post} index={index()} />
              )}
            </For>
          </ul>
        </Show>
      </div>
      <Show when={hasSponsors()}>
        <aside class="noise-aside" aria-label="Sponsored links">
          <SponsoredLinksWidget
            title={props.settings.sponsoredHeading}
            disclosure={props.settings.sponsoredDisclosure}
            links={props.settings.sponsoredLinks}
          />
        </aside>
      </Show>
    </div>
  );
}

function NoiseHomeContent() {
  const feed = useQuery(noiseHomeQuery);
  const data = createMemo(() => feed.data);

  return (
    <Show when={data()}>
      {(current) => (
        <>
          <header class="noise-masthead">
            <div class="noise-masthead-top caps">
              <span>acw / noise</span>
              <span>dispatches &amp; yelling</span>
            </div>
            <h1>{current().settings.title || "Noise"}</h1>
            <div class="noise-masthead-bottom">
              <p class="noise-masthead-tagline">
                {current().settings.tagline || "yelling at the interwebs"}
              </p>
              <p class="noise-kicker caps">
                {current().posts.length > 0
                  ? `${current().posts.length} dispatch${
                      current().posts.length === 1 ? "" : "es"
                    }`
                  : "awaiting the first yell"}
              </p>
            </div>
          </header>

          <Show
            when={current().gated}
            fallback={
              <Show
                when={current().error}
                fallback={
                  <Show
                    when={current().posts.length > 0}
                    fallback={
                      <div class="noise-empty">
                        <p class="noise-kicker caps">Quiet for now</p>
                        <h2>No dispatches yet.</h2>
                        <p>
                          The newspaper is loaded. Add a Noise post in the
                          Sanity Studio and it will show up here.
                        </p>
                      </div>
                    }
                  >
                    <NoiseFeed
                      posts={current().posts}
                      settings={current().settings}
                    />
                  </Show>
                }
              >
                {(message) => (
                  <p class="account-alert account-alert-error" role="alert">
                    {message()}
                  </p>
                )}
              </Show>
            }
          >
            <NoiseGate
              message={current().loginGateMessage}
              redirect="/noise"
            />
          </Show>
        </>
      )}
    </Show>
  );
}

export default function NoiseHomePage() {
  return (
    <main class="noise-page">
      <Loading fallback={<p class="shop-status">Loading Noise…</p>}>
        <NoiseHomeContent />
      </Loading>
    </main>
  );
}
