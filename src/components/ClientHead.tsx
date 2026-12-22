import { createEffect, createMemo } from "solid-js";
import { useRouterState } from "@tanstack/solid-router";

import { resolveHead } from "../lib/head";

// Lightweight client-side counterpart to TanStack's <HeadContent>. HeadContent
// registers tags through Solid's head registry with several reactive memos;
// hydrating that registry is a measurable part of first-load main-thread
// work. The server renders <ServerHead />, while the client just keeps title
// and description in sync as routes change.
export default function ClientHead() {
  const matches = useRouterState({ select: (state) => state.matches });
  const head = createMemo(() =>
    resolveHead(matches().map((match) => match.meta)),
  );

  createEffect(
    () => head(),
    (next) => {
      if (document.title !== next.title) document.title = next.title;
      if (!next.description) return;
      let tag = document.head.querySelector('meta[name="description"]');
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute("name", "description");
        document.head.append(tag);
      }
      if (tag.getAttribute("content") !== next.description) {
        tag.setAttribute("content", next.description);
      }
    },
  );

  return null;
}
