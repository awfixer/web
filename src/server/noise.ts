import "server-only";

import * as Sentry from "@sentry/solid/solid2";

import type {
  NoiseBlock,
  NoiseHomeData,
  NoisePost,
  NoisePostData,
  NoisePostSummary,
  NoiseSettings,
} from "../lib/noise";
import { readAccount } from "./account";
import { CONTENT_BODY_PROJECTION, sanityQuery } from "./sanity";

const FALLBACK_SETTINGS: NoiseSettings = {
  title: "Noise",
  tagline: "yelling at the interwebs",
  loginGating: false,
  loginGateMessage:
    "Noise is for account members. Sign in to keep reading.",
  sponsoredHeading: "Sponsored links",
  sponsoredDisclosure: "Paid placements",
  sponsoredLinks: [],
};

const SETTINGS_QUERY = `*[_type == "noiseSettings"][0]{
  title,
  tagline,
  loginGating,
  loginGateMessage,
  sponsoredHeading,
  sponsoredDisclosure,
  "sponsoredLinks": sponsoredLinks[active != false]{
    label,
    url,
    note,
    active,
    "logoUrl": logo.asset->url
  }
}`;

const POSTS_QUERY = `*[_type == "post" && defined(slug.current)] | order(coalesce(publishedAt, _createdAt) desc)[0...60]{
  _id,
  title,
  "slug": slug.current,
  kicker,
  dek,
  publishedAt,
  author,
  "tags": tags[],
  featured,
  membersOnly,
  sponsored,
  "coverImageUrl": coverImage.asset->url,
  "coverImageWidth": coverImage.asset->metadata.dimensions.width,
  "coverImageHeight": coverImage.asset->metadata.dimensions.height
}`;

const POST_QUERY = `*[_type == "post" && slug.current == $slug][0]{
  _id,
  title,
  "slug": slug.current,
  kicker,
  dek,
  publishedAt,
  updatedAt,
  author,
  "tags": tags[],
  featured,
  membersOnly,
  sponsored,
  "coverImageUrl": coverImage.asset->url,
  "coverImageWidth": coverImage.asset->metadata.dimensions.width,
  "coverImageHeight": coverImage.asset->metadata.dimensions.height,
  ${CONTENT_BODY_PROJECTION}
}`;

async function loadSettings(): Promise<NoiseSettings> {
  try {
    const settings = await sanityQuery<Partial<NoiseSettings>>(SETTINGS_QUERY);
    if (!settings) return FALLBACK_SETTINGS;
    return {
      ...FALLBACK_SETTINGS,
      ...settings,
      sponsoredLinks: Array.isArray(settings.sponsoredLinks)
        ? settings.sponsoredLinks
        : [],
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadNoiseSettings" },
    });
    return FALLBACK_SETTINGS;
  }
}

export async function loadNoiseHome(): Promise<NoiseHomeData> {
  const [settings, account] = await Promise.all([loadSettings(), readAccount()]);
  const signedIn = Boolean(account);

  if (settings.loginGating && !signedIn) {
    return {
      configured: true,
      gated: true,
      signedIn,
      settings,
      posts: [],
      loginGateMessage: settings.loginGateMessage,
    };
  }

  try {
    const posts = (await sanityQuery<NoisePostSummary[]>(POSTS_QUERY)) ?? [];
    return {
      configured: true,
      gated: false,
      signedIn,
      settings,
      posts,
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadNoiseHome" },
    });
    return {
      configured: true,
      gated: false,
      signedIn,
      settings,
      posts: [],
      error: "Noise could not be reached right now.",
    };
  }
}

export async function loadNoisePost(slug: string): Promise<NoisePostData> {
  const cleanSlug = typeof slug === "string" ? slug.trim() : "";
  const [settings, account] = await Promise.all([loadSettings(), readAccount()]);
  const signedIn = Boolean(account);

  if (!cleanSlug) {
    return {
      configured: true,
      gated: false,
      signedIn,
      settings,
      post: null,
      notFound: true,
    };
  }

  if (settings.loginGating && !signedIn) {
    return {
      configured: true,
      gated: true,
      signedIn,
      settings,
      post: null,
      loginGateMessage: settings.loginGateMessage,
    };
  }

  try {
    const post = await sanityQuery<NoisePost>(POST_QUERY, { slug: cleanSlug });
    if (!post) {
      return {
        configured: true,
        gated: false,
        signedIn,
        settings,
        post: null,
        notFound: true,
      };
    }
    if (post.membersOnly && !signedIn) {
      return {
        configured: true,
        gated: true,
        signedIn,
        settings,
        post: null,
        loginGateMessage:
          "This story is for account members. Sign in to keep reading.",
      };
    }
    return {
      configured: true,
      gated: false,
      signedIn,
      settings,
      post: {
        ...post,
        body: (post.body ?? []) as NoiseBlock[],
      },
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "sanity", operation: "loadNoisePost" },
      extra: { slug: cleanSlug },
    });
    return {
      configured: true,
      gated: false,
      signedIn,
      settings,
      post: null,
      error: "Noise could not be reached right now.",
    };
  }
}
