export interface PageHead {
  meta: Array<{ title: string } | { name: string; content: string }>;
}

export const SITE_NAME = "acw";
export const SITE_DESCRIPTION =
  "acw — austin's corner of the internet. things made for the love of the game, logged places, noise, and the shop.";

/** Route head with the document title and a non-empty meta description. */
export function pageHead(title: string, description: string): PageHead {
  return {
    meta: [
      { title },
      { name: "description", content: description },
    ],
  };
}
