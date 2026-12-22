import { GET } from "@solidjs/web/server-functions";

import {
  loadLegalIndex,
  loadLegalPage,
  loadMarketingPage,
} from "../server/pages";
import type { NoiseBlock } from "./noise";

export interface LegalPageSummary {
  _id: string;
  title: string;
  slug: string;
  dek?: string | null;
  updatedAt?: string | null;
}

export interface LegalPage extends LegalPageSummary {
  body?: NoiseBlock[] | null;
}

export interface LegalIndexData {
  pages: LegalPageSummary[];
  error?: string;
}

export interface LegalPageData {
  page: LegalPage | null;
  notFound?: boolean;
  error?: string;
}

export interface MarketingPage {
  _id: string;
  title: string;
  slug: string;
  kicker?: string | null;
  dek?: string | null;
  updatedAt?: string | null;
  coverImageUrl?: string | null;
  coverImageWidth?: number | null;
  coverImageHeight?: number | null;
  coverImageAlt?: string | null;
  coverImageCaption?: string | null;
  body?: NoiseBlock[] | null;
}

export interface MarketingPageData {
  page: MarketingPage | null;
  notFound?: boolean;
  error?: string;
}

export const getLegalIndex = GET(async (): Promise<LegalIndexData> => {
  "use server";
  return loadLegalIndex();
});

export const getLegalPage = GET(
  async (slug: string): Promise<LegalPageData> => {
    "use server";
    return loadLegalPage(slug);
  },
);

export const getMarketingPage = GET(
  async (slug: string): Promise<MarketingPageData> => {
    "use server";
    return loadMarketingPage(slug);
  },
);
