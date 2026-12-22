import "server-only";

import * as Sentry from "@sentry/solid/solid2";

import type {
  LegalIndexData,
  LegalPage,
  LegalPageData,
  LegalPageSummary,
  MarketingPage,
  MarketingPageData,
} from "../lib/pages";
import type { NoiseBlock } from "../lib/noise";
import { CONTENT_BODY_PROJECTION, sanityQuery } from "./sanity";

const LEGAL_INDEX_QUERY = `*[_type == "legalPage" && defined(slug.current)] | order(coalesce(order, 9999) asc, title asc){
  _id,
  title,
  "slug": slug.current,
  dek,
  updatedAt
}`;

const LEGAL_PAGE_QUERY = `*[_type == "legalPage" && slug.current == $slug][0]{
  _id,
  title,
  "slug": slug.current,
  dek,
  updatedAt,
  ${CONTENT_BODY_PROJECTION}
}`;

const MARKETING_PAGE_QUERY = `*[_type == "page" && slug.current == $slug][0]{
  _id,
  title,
  "slug": slug.current,
  kicker,
  dek,
  updatedAt,
  "coverImageUrl": coverImage.asset->url,
  "coverImageWidth": coverImage.asset->metadata.dimensions.width,
  "coverImageHeight": coverImage.asset->metadata.dimensions.height,
  "coverImageAlt": coverImage.alt,
  "coverImageCaption": coverImage.caption,
  ${CONTENT_BODY_PROJECTION}
}`;

function cleanSlug(slug: unknown): string {
  return typeof slug === "string" ? slug.trim() : "";
}

export async function loadLegalIndex(): Promise<LegalIndexData> {
  try {
    const pages = (await sanityQuery<LegalPageSummary[]>(LEGAL_INDEX_QUERY)) ?? [];
    return { pages };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadLegalIndex" },
    });
    return {
      pages: [],
      error: "Legal pages could not be reached right now.",
    };
  }
}

export async function loadLegalPage(slug: string): Promise<LegalPageData> {
  const clean = cleanSlug(slug);
  if (!clean) {
    return { page: null, notFound: true };
  }

  try {
    const page = await sanityQuery<LegalPage>(LEGAL_PAGE_QUERY, {
      slug: clean,
    });
    if (!page) {
      return { page: null, notFound: true };
    }
    return {
      page: {
        ...page,
        body: (page.body ?? []) as NoiseBlock[],
      },
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadLegalPage" },
      extra: { slug: clean },
    });
    return {
      page: null,
      error: "That legal page could not be reached right now.",
    };
  }
}

export async function loadMarketingPage(slug: string): Promise<MarketingPageData> {
  const clean = cleanSlug(slug);
  if (!clean) {
    return { page: null, notFound: true };
  }

  try {
    const page = await sanityQuery<MarketingPage>(MARKETING_PAGE_QUERY, {
      slug: clean,
    });
    if (!page) {
      return { page: null, notFound: true };
    }
    return {
      page: {
        ...page,
        body: (page.body ?? []) as NoiseBlock[],
      },
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadMarketingPage" },
      extra: { slug: clean },
    });
    return {
      page: null,
      error: "That page could not be reached right now.",
    };
  }
}
