import { For, NoHydration, Show, createMemo } from "solid-js";

import {
  getPodEpisode,
  podEpisodeNeighbours,
  podEpisodeState,
  podShow,
  type PodEpisode,
} from "../lib/pod";
import { ArrowLeft, ArrowUpRight } from "./Arrow";
import { PodWordmark } from "./PodChrome";

const DOCKET_NUMERALS = ["i", "ii", "iii", "iv", "v", "vi"] as const;

function audioLabel(episode: PodEpisode): string {
  return `${episode.title} audio`;
}

export function EpisodeBody(props: { episode: PodEpisode }) {
  return (
    <>
      <div class="pod-episode-audio">
        <Show
          when={props.episode.audioUrl}
          fallback={
            <div class="pod-audio-empty">
              <p class="pod-subhead caps">Audio</p>
              <p class="pod-fine">
                The tape does not exist. When it does, it plays here, and the
                transcript goes up with it, not a week later.
              </p>
            </div>
          }
        >
          {(audioUrl) => (
            <figure class="pod-audio">
              <figcaption class="pod-subhead caps">
                {props.episode.kind === "trailer"
                  ? "The trailer / audio"
                  : `Episode ${props.episode.number} / audio`}
              </figcaption>
              <audio
                controls
                preload="metadata"
                src={audioUrl()}
                aria-label={audioLabel(props.episode)}
              >
                <a href={audioUrl()}>Download the audio</a>
              </audio>
            </figure>
          )}
        </Show>
      </div>

      <Show when={(props.episode.about?.length ?? 0) > 0}>
        <section
          class="pod-episode-section"
          aria-labelledby="pod-episode-about"
        >
          <h2 id="pod-episode-about" class="pod-subhead caps">
            About this {props.episode.kind === "trailer" ? "trailer" : "episode"}
          </h2>
          <div class="pod-prose">
            <For each={props.episode.about ?? []}>
              {(paragraph) => <p>{paragraph}</p>}
            </For>
          </div>
        </section>
      </Show>

      <Show when={(props.episode.docket?.length ?? 0) > 0}>
        <section
          class="pod-episode-section"
          aria-labelledby="pod-episode-docket"
        >
          <h2 id="pod-episode-docket" class="pod-subhead caps">
            The paperwork
          </h2>
          <ol class="pod-points">
            <For each={props.episode.docket ?? []}>
              {(item, index) => (
                <li class="pod-point">
                  <span class="pod-rule-number caps">
                    [{DOCKET_NUMERALS[index()] ?? index() + 1}]
                  </span>
                  <p>{item}</p>
                </li>
              )}
            </For>
          </ol>
          <p class="pod-fine pod-docket-note">
            Full citations go up with the audio. We do not publish half a
            citation.
          </p>
        </section>
      </Show>

      <Show when={(props.episode.transcript?.length ?? 0) > 0}>
        <section
          class="pod-episode-section pod-transcript"
          aria-labelledby="pod-episode-transcript"
        >
          <h2 id="pod-episode-transcript" class="pod-subhead caps">
            Transcript
          </h2>
          <For each={props.episode.transcript ?? []}>
            {(section) => (
              <div class="pod-transcript-section">
                <Show when={section.heading}>
                  {(heading) => <h3>{heading()}</h3>}
                </Show>
                <div class="pod-prose">
                  <For each={section.paragraphs}>
                    {(paragraph) => <p>{paragraph}</p>}
                  </For>
                </div>
              </div>
            )}
          </For>
        </section>
      </Show>
    </>
  );
}

function EpisodePage(props: { slug: string }) {
  const episode = createMemo(() => getPodEpisode(props.slug));
  const neighbours = createMemo(() => podEpisodeNeighbours(props.slug));

  return (
    <NoHydration>
      <Show
      when={episode()}
      fallback={
        <main class="doc-page pod-missing">
          <div class="empty-panel">
            <p class="noise-kicker caps">404</p>
            <h1>Not found.</h1>
            <p>
              That episode is not here.{" "}
              <a href="/pod">Back to the podcast</a>.
            </p>
          </div>
        </main>
      }
    >
      {(current) => (
        <main class="pod-page pod-episode-page">
          <div class="doc-rail pod-rail caps">
            <a href="/pod" class="back-link">
              <ArrowLeft /> Pod
            </a>
            <span>the podcast / {podShow.season.label}</span>
          </div>

          <article class="pod-episode-article">
            <header class="pod-episode-header">
              <p class="doc-kicker caps">
                the podcast /{" "}
                {current().kind === "trailer"
                  ? "trailer"
                  : `episode ${current().number}`}
              </p>
              <h1>{current().title}</h1>
              <p class="doc-dek">{current().dek}</p>

              <dl class="pod-episode-meta">
                <div>
                  <dt class="caps">Episode</dt>
                  <dd>{current().number}</dd>
                </div>
                <div>
                  <dt class="caps">Tag</dt>
                  <dd>[{current().tag}]</dd>
                </div>
                <div>
                  <dt class="caps">Audio</dt>
                  <dd>{podEpisodeState(current())}</dd>
                </div>
              </dl>
            </header>

            <EpisodeBody episode={current()} />

            <nav
              class={[
                "pod-episode-nav",
                { "is-single": !neighbours().previous || !neighbours().next },
              ]}
              aria-label="Season navigation"
            >
              <Show
                when={neighbours().previous}
                fallback={<span class="pod-episode-nav-empty" />}
              >
                {(previous) => (
                  <a
                    href={`/pod/${previous().slug}`}
                    class="pod-episode-nav-link"
                  >
                    <span class="pod-episode-nav-label caps">
                      <ArrowLeft /> {previous().number} / previous
                    </span>
                    <span class="pod-episode-nav-title">
                      {previous().title}
                    </span>
                  </a>
                )}
              </Show>
              <Show when={neighbours().next}>
                {(next) => (
                  <a
                    href={`/pod/${next().slug}`}
                    class="pod-episode-nav-link pod-episode-nav-next"
                  >
                    <span class="pod-episode-nav-label caps">
                      {next().number} / next <ArrowUpRight />
                    </span>
                    <span class="pod-episode-nav-title">{next().title}</span>
                  </a>
                )}
              </Show>
            </nav>

            <footer class="pod-episode-foot">
              <a href="/pod" class="back-link caps">
                <ArrowLeft /> Back to the podcast
              </a>
              <span class="pod-episode-wordmark">
                <PodWordmark />
              </span>
            </footer>
          </article>
        </main>
      )}
      </Show>
    </NoHydration>
  );
}

export default EpisodePage;
