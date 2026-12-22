import { For, NoHydration, Show } from "solid-js";

import {
  podEpisodeState,
  podEpisodes,
  podProgress,
  podShow,
} from "../lib/pod";
import { ArrowUpRight } from "./Arrow";
import { PodDocumentArt, PodSectionTitle, PodWordmark } from "./PodChrome";
import PodSubscribe from "./PodSubscribe";

export default function PodHomePage() {
  const progress = podProgress();

  return (
    <NoHydration>
      <main class="pod-page">
      <header class="pod-masthead">
        <div class="pod-masthead-top caps">
          <span>acw / pod</span>
          <span>{podShow.status}</span>
        </div>

        <div class="pod-masthead-main">
          <h1 id="pod-title" class="pod-wordmark-display">
            <PodWordmark />
          </h1>

          <p class="pod-tagline">
            <span class="pod-tagline-quote" aria-hidden="true">
              “
            </span>
            {podShow.tagline.before}
            <span class="pod-redaction">{podShow.tagline.redacted}</span>{" "}
            <br class="pod-tagline-break" />
            {podShow.tagline.after}
            <span class="pod-tagline-quote" aria-hidden="true">
              ”
            </span>
          </p>

          <p class="pod-lede">{podShow.lede}</p>

          <div class="pod-actions">
            <a href="/pod/trailer" class="pod-button pod-button-primary">
              Start with the trailer <ArrowUpRight />
            </a>
            <a href="#episodes" class="pod-link">
              See all episodes <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>

        <ul class="pod-facts caps" aria-label="Show facts">
          <For each={podShow.facts}>{(fact) => <li>{fact}</li>}</For>
        </ul>
      </header>

      <section
        id="premise"
        class="pod-section pod-section-invert"
        aria-labelledby="pod-premise-title"
      >
        <div class="pod-section-head">
          <PodSectionTitle id="pod-premise-title" label="the premise" />
          <p class="pod-section-note caps">the argument</p>
        </div>

        <div class="pod-premise-grid">
          <p class="pod-lead">{podShow.premise.lead}</p>
          <div class="pod-prose">
            <For each={podShow.premise.paragraphs}>
              {(paragraph) => <p>{paragraph}</p>}
            </For>
            <blockquote class="pod-pullquote">
              <p>{podShow.premise.quote}</p>
            </blockquote>
            <p class="pod-fine">{podShow.premise.byline}</p>
            <div class="pod-actions">
              <a href={podShow.premise.whoHref} class="pod-link">
                {podShow.premise.whoLabel} <ArrowUpRight />
              </a>
            </div>
          </div>
        </div>

        <ul class="pod-exhibits" aria-label="Exhibits">
          <For each={podShow.premise.exhibits}>
            {(exhibit) => (
              <li class="pod-exhibit">
                <span class="pod-exhibit-label caps">{exhibit.label}</span>
                <h3>{exhibit.title}</h3>
                <p>{exhibit.body}</p>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section
        id="episodes"
        class="pod-section"
        aria-labelledby="pod-episodes-title"
      >
        <div class="pod-section-head">
          <PodSectionTitle id="pod-episodes-title" label="episodes" />
          <p class="pod-section-note caps">{podShow.status}</p>
        </div>

        <ol class="pod-episode-list">
          <For each={podEpisodes}>
            {(episode) => (
              <li>
                <article class="pod-episode">
                  <span class="pod-episode-index caps">{episode.number}</span>
                  <div class="pod-episode-main">
                    <div class="pod-episode-meta caps">
                      <span>[{episode.tag}]</span>
                      <Show when={episode.runtime}>
                        {(runtime) => <span>{runtime()}</span>}
                      </Show>
                      <span>{podEpisodeState(episode)}</span>
                    </div>
                    <h3>
                      <a
                        href={`/pod/${episode.slug}`}
                        class="pod-episode-title"
                      >
                        {episode.title}
                      </a>
                    </h3>
                    <p class="pod-episode-dek">{episode.dek}</p>
                  </div>
                  <span class="pod-episode-arrow" aria-hidden="true">
                    <ArrowUpRight />
                  </span>
                </article>
              </li>
            )}
          </For>
        </ol>

        <div class="pod-episodes-foot">
          <div class="pod-episodes-count">
            <p class="pod-fine">
              {progress.written} of {progress.total} written.{" "}
              {progress.released} of {progress.total} released. This line moves
              when one of those numbers does.
            </p>
            <p class="pod-fine">{podShow.season.commitment}</p>
          </div>
          <a href="#updates" class="pod-link">
            Get email updates <span aria-hidden="true">→</span>
          </a>
        </div>
      </section>

      <section
        id="trailer"
        class="pod-section pod-split pod-section-invert"
        aria-labelledby="pod-trailer-title"
      >
        <div class="pod-split-copy">
          <PodSectionTitle id="pod-trailer-title" label="trailer" />
          <p class="pod-lead">{podShow.trailer.lead}</p>
          <p class="pod-body">{podShow.trailer.body}</p>
          <div class="pod-actions">
            <a href="/pod/trailer" class="pod-button pod-button-primary">
              Open the trailer <ArrowUpRight />
            </a>
          </div>
          <p class="pod-fine">{podShow.trailer.fine}</p>
        </div>

        <figure class="pod-frame">
          <PodDocumentArt variant="clause" />
          <figcaption>
            Not a real document. A real format.
          </figcaption>
        </figure>
      </section>

      <section
        id="method"
        class="pod-section pod-split pod-split-reverse"
        aria-labelledby="pod-method-title"
      >
        <figure class="pod-frame">
          <PodDocumentArt variant="signature" />
          <figcaption>Also not a real document. Also a real format.</figcaption>
        </figure>

        <div class="pod-split-copy">
          <PodSectionTitle id="pod-method-title" label="the method" />
          <p class="pod-lead">{podShow.method.lead}</p>
          <p class="pod-body">{podShow.method.body}</p>

          <ol class="pod-rules">
            <For each={podShow.method.rules}>
              {(rule) => (
                <li class="pod-rule">
                  <span class="pod-rule-number caps">{rule.number}</span>
                  <div>
                    <h3>{rule.title}</h3>
                    <p>{rule.body}</p>
                  </div>
                </li>
              )}
            </For>
          </ol>

          <div class="pod-prose pod-paperwork">
            <For each={podShow.method.paperwork}>
              {(paragraph) => <p>{paragraph}</p>}
            </For>
          </div>
        </div>
      </section>

      <section
        id="updates"
        class="pod-section pod-updates"
        aria-labelledby="pod-updates-title"
      >
        <div class="pod-updates-copy">
          <PodSectionTitle id="pod-updates-title" label="updates" />
          <p class="pod-lead">{podShow.updates.lead}</p>
          <p class="pod-body">{podShow.updates.body}</p>
          <PodSubscribe />
          <p class="pod-fine">{podShow.updates.fine}</p>
        </div>

        <div class="pod-updates-listen">
          <h3 class="pod-subhead caps">Listening</h3>
          <ul class="pod-platforms">
            <For each={podShow.updates.platforms}>
              {(platform) => (
                <li>
                  <span class="pod-platform">
                    {platform.name} <small>{platform.state}</small>
                  </span>
                </li>
              )}
            </For>
          </ul>
          <p class="pod-fine">{podShow.updates.platformsNote}</p>
        </div>

        <aside class="pod-sponsor" aria-labelledby="pod-sponsor-name">
          <span class="pod-sponsor-label caps">{podShow.sponsor.label}</span>
          <h3 id="pod-sponsor-name" class="pod-sponsor-name">
            {podShow.sponsor.name}
          </h3>
          <blockquote class="pod-sponsor-quote">
            <p>“{podShow.sponsor.quote}”</p>
            <cite>{podShow.sponsor.attribution}</cite>
          </blockquote>
          <p class="pod-fine">{podShow.sponsor.body}</p>
        </aside>
      </section>

      <footer class="pod-colophon">
        <p class="pod-fine">{podShow.credits}</p>
        <p class="pod-colophon-meta caps">
          <span>© 2026 iResolved, LLC</span>
          <span>acw / pod</span>
        </p>
      </footer>
      </main>
    </NoHydration>
  );
}
