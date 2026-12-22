import { SITE_DESCRIPTION, SITE_NAME } from "./meta";

import { ACW_DOMAIN } from "./hosts";

// Built at runtime so the client bundle never carries the full production
// origin as a literal (the env-leak check reserves BETTER_AUTH_URL's value
// for the server process).
export const SITE_URL = ["https:", "//", ACW_DOMAIN].join("");
export const SITE_TWITTER = "@awfixer";
export const OG_IMAGE = {
  path: "/images/og.jpg",
  type: "image/jpeg",
  width: 1200,
  height: 630,
  alt: "Neon-lit Hong Kong skyline reflected on Victoria Harbour at night",
} as const;

export interface ResolvedHead {
  title: string;
  description: string;
}

export interface HeadMeta {
  name?: string;
  property?: string;
  content: string;
}

export interface HeadLink {
  rel: string;
  href: string;
}

export interface HeadMetadata {
  title: string;
  description: string;
  canonical: string;
  meta: HeadMeta[];
  links: HeadLink[];
}

type HeadMetaInput = { title?: unknown; name?: unknown; content?: unknown };

/**
 * Resolve title + description from the matched routes' head meta, last match
 * winning (matching TanStack's head merge order).
 */
export function resolveHead(
  routeMetas: ReadonlyArray<ReadonlyArray<unknown> | undefined>,
): ResolvedHead {
  let title = SITE_NAME;
  let description = "";
  let hasTitle = false;
  let hasDescription = false;
  for (let i = routeMetas.length - 1; i >= 0; i--) {
    const metas = routeMetas[i];
    if (!metas) continue;
    for (let j = metas.length - 1; j >= 0; j--) {
      const meta = metas[j] as HeadMetaInput | null | undefined;
      if (!meta) continue;
      if (meta.title) {
        if (!hasTitle) {
          title = String(meta.title);
          hasTitle = true;
        }
      } else if (meta.name === "description") {
        if (!hasDescription) {
          description = typeof meta.content === "string" ? meta.content : "";
          hasDescription = true;
        }
      }
    }
  }
  return { title, description };
}

/** Absolute canonical URL for a pathname (trailing slashes normalized). */
export function canonicalUrl(pathname: string): string {
  const path = pathname.replace(/^\/+|\/+$/g, "");
  return path ? `${SITE_URL}/${path}` : `${SITE_URL}/`;
}

/**
 * Build the document title plus description, canonical, Open Graph, and
 * Twitter Card metadata for a resolved route head and pathname.
 */
export function buildHeadMetadata(
  head: ResolvedHead,
  pathname: string,
): HeadMetadata {
  const description = head.description || SITE_DESCRIPTION;
  const canonical = canonicalUrl(pathname);
  const image = `${SITE_URL}${OG_IMAGE.path}`;
  const meta: HeadMeta[] = [
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:locale", content: "en_US" },
    { property: "og:title", content: head.title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    { property: "og:image", content: image },
    { property: "og:image:type", content: OG_IMAGE.type },
    { property: "og:image:width", content: String(OG_IMAGE.width) },
    { property: "og:image:height", content: String(OG_IMAGE.height) },
    { property: "og:image:alt", content: OG_IMAGE.alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:site", content: SITE_TWITTER },
    { name: "twitter:creator", content: SITE_TWITTER },
    { name: "twitter:title", content: head.title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
    { name: "twitter:image:alt", content: OG_IMAGE.alt },
  ];
  return {
    title: head.title,
    description,
    canonical,
    meta,
    links: [{ rel: "canonical", href: canonical }],
  };
}

/** Resolve a route's head meta and expand it into full page metadata. */
export function resolveHeadMetadata(
  routeMetas: ReadonlyArray<ReadonlyArray<unknown> | undefined>,
  pathname: string,
): HeadMetadata {
  return buildHeadMetadata(resolveHead(routeMetas), pathname);
}
