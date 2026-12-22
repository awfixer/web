export interface ResolvedHead {
  title: string;
  description: string;
}

type HeadMeta = { title?: unknown; name?: unknown; content?: unknown };

/**
 * Resolve title + description from the matched routes' head meta, last match
 * winning (matching TanStack's head merge order).
 */
export function resolveHead(
  routeMetas: ReadonlyArray<ReadonlyArray<unknown> | undefined>,
): ResolvedHead {
  let title = "acw";
  let description = "";
  let hasTitle = false;
  let hasDescription = false;
  for (let i = routeMetas.length - 1; i >= 0; i--) {
    const metas = routeMetas[i];
    if (!metas) continue;
    for (let j = metas.length - 1; j >= 0; j--) {
      const meta = metas[j] as HeadMeta | null | undefined;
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
