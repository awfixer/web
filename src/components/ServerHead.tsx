import { useHead, type HeadTag } from "@solidjs/web";
import { useRouter } from "@tanstack/solid-router";

import { resolveHead } from "../lib/head";

// Server-side head tags (title + meta description) registered directly with
// Solid's head registry. Replaces TanStack's HeadContent on the server, which
// also carries the router manifest's stylesheet links; our global and route
// styles are inlined by Document instead.
export default function ServerHead() {
  const router = useRouter();
  useHead(() => {
    const metas = router.stores.matches.get().map((match) => match.meta);
    const { title, description } = resolveHead(metas);
    const tags: HeadTag[] = [];
    if (description) {
      tags.push({
        tag: "meta",
        props: { name: "description", content: description },
      });
    }
    tags.push({ tag: "title", props: { children: title } });
    return tags;
  });
  return null;
}
