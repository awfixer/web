import { useHead, type HeadTag } from "@solidjs/web";
import { useRouter } from "@tanstack/solid-router";

import { resolveHeadMetadata } from "../lib/head";

// Server-side head tags (title, description, canonical, Open Graph, Twitter
// Card) registered directly with Solid's head registry. Replaces TanStack's
// HeadContent on the server, which also carries the router manifest's
// stylesheet links; our global and route styles are inlined by Document
// instead.
export default function ServerHead() {
  const router = useRouter();
  useHead(() => {
    const metas = router.stores.matches.get().map((match) => match.meta);
    const pathname = router.stores.location.get().pathname;
    const metadata = resolveHeadMetadata(metas, pathname);
    const tags: HeadTag[] = [];
    for (const entry of metadata.meta) {
      tags.push({
        tag: "meta",
        props: entry.property
          ? { property: entry.property, content: entry.content }
          : { name: entry.name, content: entry.content },
      });
    }
    for (const link of metadata.links) {
      tags.push({
        tag: "link",
        props: { rel: link.rel, href: link.href },
      });
    }
    tags.push({ tag: "title", props: { children: metadata.title } });
    return tags;
  });
  return null;
}
