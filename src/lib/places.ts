export interface Place {
  slug: string;
  name: string;
  type: string;
  body: string;
  excerpt: string;
}

const rawPlaceFiles = import.meta.glob<string>("../../content/places/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

function firstParagraph(body: string): string {
  const paragraph = body
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .find((part) => part !== "" && !part.startsWith("#"));
  return paragraph ?? "";
}

function parsePlaceFile(slug: string, source: string): Place {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const data: Record<string, string> = {};
  let bodyStart = 0;

  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex(
      (line, index) => index > 0 && line.trim() === "---",
    );
    if (end !== -1) {
      for (const line of lines.slice(1, end)) {
        const colon = line.indexOf(":");
        if (colon === -1) continue;
        const key = line.slice(0, colon).trim();
        let value = line.slice(colon + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (key) data[key] = value;
      }
      bodyStart = end + 1;
    }
  }

  const body = lines.slice(bodyStart).join("\n").trim();
  return {
    slug,
    name: data.place || slug,
    type: data.type || "place",
    body,
    excerpt: firstParagraph(body),
  };
}

export const places: Place[] = Object.entries(rawPlaceFiles)
  .map(([path, source]) => {
    const slug = path.split("/").pop()!.replace(/\.md$/, "");
    return parsePlaceFile(slug, source);
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const placesBySlug = new Map(places.map((place) => [place.slug, place]));

export function getPlace(slug: string): Place | undefined {
  return placesBySlug.get(slug);
}
