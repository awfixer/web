import { For, Loading, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import AppLink from "./AppLink";
import { shopCatalogQuery } from "../lib/queries";
import { ArrowUpRight } from "./Arrow";
import {
  buildSiteIndex,
  siteIndex,
  type SiteIndexEntry,
  type SiteIndexSection,
} from "../lib/site-index";
import RouteStyles from "../lib/route-styles";
import indexCss from "../styles/index.css?raw";

// App routes get client-side navigation; cross-host links (accounts/dash) and
// raw files (/llms.txt) stay plain anchors.
function isAppPath(href: string): boolean {
  return href.startsWith("/") && href !== "/llms.txt";
}

function IndexRow(props: { entry: SiteIndexEntry; index: number }) {
  const inner = () => (
    <>
      <span class="index-number">
        {String(props.index + 1).padStart(2, "0")}
      </span>
      <span class="index-copy">
        <span class="index-entry-head">
          <span class="index-entry-title">{props.entry.title}</span>
          <Show when={props.entry.tag}>
            {(tag) => <span class="index-tag caps">{tag()}</span>}
          </Show>
        </span>
        <span class="index-entry-desc">{props.entry.description}</span>
      </span>
      <span class="index-path" aria-hidden="true">
        {props.entry.href}
      </span>
      <span class="index-arrow" aria-hidden="true">
        <ArrowUpRight />
      </span>
    </>
  );
  return (
    <li>
      <Show
        when={isAppPath(props.entry.href)}
        fallback={
          <a class="index-row" href={props.entry.href}>
            {inner()}
          </a>
        }
      >
        <AppLink class="index-row" to={props.entry.href}>
          {inner()}
        </AppLink>
      </Show>
    </li>
  );
}

function IndexSection(props: { section: SiteIndexSection }) {
  return (
    <section
      class="index-section"
      aria-labelledby={`index-section-${props.section.id}`}
    >
      <header class="index-section-head">
        <h2 id={`index-section-${props.section.id}`}>{props.section.title}</h2>
        <Show when={props.section.description}>
          {(description) => <p>{description()}</p>}
        </Show>
      </header>
      <ul class="index-list">
        <For each={props.section.entries}>
          {(entry, index) => <IndexRow entry={entry} index={index()} />}
        </For>
      </ul>
    </section>
  );
}

function IndexSections(props: { sections: SiteIndexSection[] }) {
  return (
    <div class="index-sections">
      <For each={props.sections}>
        {(section) => <IndexSection section={section} />}
      </For>
    </div>
  );
}

function IndexSectionsWithShop() {
  const catalog = useQuery(shopCatalogQuery);
  const index = createMemo(() => {
    const data = catalog.data;
    return buildSiteIndex(
      data.configured && !data.error ? data.products : [],
    );
  });

  return <IndexSections sections={index().sections} />;
}

export default function IndexPage() {
  return (
    <main class="index-page">
      <RouteStyles id="index" css={indexCss} />
      <header class="index-head">
        <div class="index-title">
          <p class="index-kicker caps">llms.txt / for humans</p>
          <h1>index</h1>
        </div>
        <p class="index-meta">
          <a href="/llms.txt">
            llms.txt <ArrowUpRight />
          </a>
        </p>
      </header>

      <div class="index-intro">
        <p class="index-summary">{siteIndex.summary}</p>
        <p class="index-note">{siteIndex.note}</p>
      </div>

      <Loading fallback={<IndexSections sections={siteIndex.sections} />}>
        <IndexSectionsWithShop />
      </Loading>
    </main>
  );
}
