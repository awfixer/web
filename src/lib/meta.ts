export interface PageHead {
  meta: Array<{ title: string } | { name: string; content: string }>;
}

/** Route head with the document title and a non-empty meta description. */
export function pageHead(title: string, description: string): PageHead {
  return {
    meta: [
      { title },
      { name: "description", content: description },
    ],
  };
}
