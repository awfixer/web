import { GET } from "@solidjs/web/server-functions";

import { loadNoiseHome, loadNoisePost } from "../server/noise";

export interface NoiseSponsoredLink {
  label: string;
  url: string;
  note?: string | null;
  logoUrl?: string | null;
  active?: boolean;
}

export interface NoiseSettings {
  title: string;
  tagline?: string | null;
  loginGating: boolean;
  loginGateMessage?: string | null;
  sponsoredHeading?: string | null;
  sponsoredDisclosure?: string | null;
  sponsoredLinks: NoiseSponsoredLink[];
}

export interface NoiseProduct {
  _id: string;
  medusaId?: string | null;
  title: string;
  handle: string;
  description?: string | null;
  thumbnail?: string | null;
  price?: number | null;
  currency?: string | null;
  isTestItem?: boolean;
}

export interface NoisePostSummary {
  _id: string;
  title: string;
  slug: string;
  kicker?: string | null;
  dek?: string | null;
  publishedAt?: string | null;
  author?: string | null;
  tags?: string[] | null;
  featured?: boolean;
  membersOnly?: boolean;
  sponsored?: boolean;
  coverImageUrl?: string | null;
  coverImageWidth?: number | null;
  coverImageHeight?: number | null;
}

export interface NoiseSpan {
  _type?: string;
  _key?: string;
  text?: string;
  marks?: string[];
}

export interface NoiseMarkDef {
  _key?: string;
  _type?: string;
  href?: string;
  blank?: boolean;
}

export interface NoiseBlock {
  _key?: string;
  _type: string;
  children?: NoiseSpan[];
  markDefs?: NoiseMarkDef[];
  style?: string;
  listItem?: string;
  level?: number;
  text?: string;
  quote?: string;
  attribution?: string;
  imageUrl?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  alt?: string | null;
  caption?: string | null;
  product?: NoiseProduct | null;
  eyebrow?: string | null;
  blurb?: string | null;
  showPrice?: boolean;
  title?: string | null;
  disclosure?: string | null;
  links?: NoiseSponsoredLink[] | null;
}

export interface NoisePost extends NoisePostSummary {
  updatedAt?: string | null;
  body?: NoiseBlock[] | null;
}

export interface NoiseHomeData {
  configured: boolean;
  gated: boolean;
  signedIn: boolean;
  settings: NoiseSettings;
  posts: NoisePostSummary[];
  loginGateMessage?: string | null;
  error?: string;
}

export interface NoisePostData {
  configured: boolean;
  gated: boolean;
  signedIn: boolean;
  settings: NoiseSettings;
  post: NoisePost | null;
  notFound?: boolean;
  loginGateMessage?: string | null;
  error?: string;
}

export const getNoiseHome = GET(async (): Promise<NoiseHomeData> => {
  "use server";
  return loadNoiseHome();
});

export const getNoisePost = GET(
  async (slug: string): Promise<NoisePostData> => {
    "use server";
    return loadNoisePost(slug);
  },
);

export function sanityImageUrl(
  url: string | null | undefined,
  width: number,
): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("auto", "format");
    parsed.searchParams.set("fit", "max");
    parsed.searchParams.set("w", String(width));
    parsed.searchParams.set("q", "80");
    return parsed.toString();
  } catch {
    return url;
  }
}

export function formatNoiseDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  })
    .format(date)
    .toUpperCase();
}
