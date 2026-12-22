import { createEffect, createMemo } from "solid-js";
import { useRouterState } from "@tanstack/solid-router";

import {
  resolveHeadMetadata,
  type HeadLink,
  type HeadMeta,
} from "../lib/head";

function findMeta(entry: HeadMeta): HTMLMetaElement | null {
  const attr = entry.property ? "property" : "name";
  const key = entry.property ?? entry.name;
  if (!key) return null;
  for (const tag of document.head.querySelectorAll<HTMLMetaElement>(
    `meta[${attr}]`,
  )) {
    if (tag.getAttribute(attr) === key) return tag;
  }
  return null;
}

function syncMeta(entry: HeadMeta) {
  const attr = entry.property ? "property" : "name";
  const key = entry.property ?? entry.name;
  if (!key) return;
  let tag = findMeta(entry);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attr, key);
    document.head.append(tag);
  }
  if (tag.getAttribute("content") !== entry.content) {
    tag.setAttribute("content", entry.content);
  }
}

function syncLink(link: HeadLink) {
  let tag = document.head.querySelector<HTMLLinkElement>(
    `link[rel="${link.rel}"]`,
  );
  if (!tag) {
    tag = document.createElement("link");
    tag.setAttribute("rel", link.rel);
    document.head.append(tag);
  }
  if (tag.getAttribute("href") !== link.href) {
    tag.setAttribute("href", link.href);
  }
}

// Lightweight client-side counterpart to TanStack's <HeadContent>. HeadContent
// registers tags through Solid's head registry with several reactive memos;
// hydrating that registry is a measurable part of first-load main-thread
// work. The server renders <ServerHead />, while the client keeps the title,
// description, canonical, Open Graph, and Twitter Card tags in sync as routes
// change.
export default function ClientHead() {
  const matches = useRouterState({ select: (state) => state.matches });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const head = createMemo(() =>
    resolveHeadMetadata(
      matches().map((match) => match.meta),
      pathname(),
    ),
  );

  createEffect(
    () => head(),
    (next) => {
      if (document.title !== next.title) document.title = next.title;
      for (const entry of next.meta) syncMeta(entry);
      for (const link of next.links) syncLink(link);
    },
  );

  return null;
}
