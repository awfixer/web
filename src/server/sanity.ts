import "server-only";

const SANITY_PROJECT_ID = "dsjkd3nk";
const SANITY_DATASET = "production";
const SANITY_API_VERSION = "2026-12-21";
const SANITY_QUERY_URL = `https://${SANITY_PROJECT_ID}.api.sanity.io/v${SANITY_API_VERSION}/data/query/${SANITY_DATASET}`;

// Shared GROQ projection for rich content documents (posts, legal pages,
// marketing pages). Custom blocks resolve their referenced assets/products
// into the flat shape the storefront renderer expects.
export const CONTENT_BODY_PROJECTION = `body[]{
  ...,
  _type == "imageBlock" => {
    ...,
    "imageUrl": image.asset->url,
    "imageWidth": image.asset->metadata.dimensions.width,
    "imageHeight": image.asset->metadata.dimensions.height
  },
  _type == "productEmbed" => {
    ...,
    "product": product->{
      _id,
      medusaId,
      title,
      handle,
      description,
      thumbnail,
      price,
      currency,
      isTestItem
    }
  },
  _type == "sponsoredLinks" => {
    ...,
    "links": links[]{
      ...,
      "logoUrl": logo.asset->url
    }
  }
}`;

export async function sanityQuery<T>(
  query: string,
  params?: Record<string, unknown>,
): Promise<T | null> {
  const url = new URL(SANITY_QUERY_URL);
  url.searchParams.set("query", query);
  url.searchParams.set("perspective", "published");
  // Sanity's HTTP query API receives GROQ parameters as top-level `$name`
  // query-string entries whose values are JSON-encoded.
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(`$${key}`, JSON.stringify(value));
    }
  }

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Sanity query failed with HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    result?: T | null;
    error?: { message?: string };
  };
  if (payload.error) {
    throw new Error(payload.error.message || "Sanity query failed");
  }
  return payload.result ?? null;
}
