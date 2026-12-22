import { For, NoHydration } from "solid-js";

import { podEpisodes, podShow } from "../lib/pod";
import { ArrowUpRight } from "./Arrow";
import { PodSectionTitle, PodWordmark } from "./PodChrome";
import PodSubscribe from "./PodSubscribe";

const episodeCount = podEpisodes.filter(
  (episode) => episode.kind === "episode",
).length;

export default function PodHomePage() {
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
          <p class="pod-section-note caps">
            {episodeCount} of {podShow.season.totalEpisodes} /{" "}
            {podShow.season.label}
          </p>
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
                      <span>{episode.runtime}</span>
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
          <p class="pod-fine">{podShow.season.note}</p>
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
          <p class="pod-fine">02:08 / audio at launch</p>
        </div>

        <figure class="pod-frame">
          <img
            src="/pod/mic.webp"
            alt="A condenser microphone on a stand in a recording studio."
            width="1200"
            height="1500"
            loading="lazy"
            decoding="async"
          />
        </figure>
      </section>

      <section
        id="method"
        class="pod-section pod-split pod-split-reverse"
        aria-labelledby="pod-method-title"
      >
        <figure class="pod-frame">
          <img
            src="/pod/studio.webp"
            alt="A mixing console, headphones and a tape deck in a broadcast studio."
            width="1000"
            height="1250"
            loading="lazy"
            decoding="async"
          />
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
            <For each={podShow.updates.upcomingPlatforms}>
              {(platform) => (
                <li>
                  <span class="pod-platform">
                    {platform} <small>at launch</small>
                  </span>
                </li>
              )}
            </For>
          </ul>
          <p class="pod-fine">
            Every platform will open the same feed. Pick one; we don’t mind
            which.
          </p>
        </div>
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
