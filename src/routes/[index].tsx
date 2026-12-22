import { createFileRoute } from "@tanstack/solid-router";

import IndexPage from "../components/IndexPage";
import { prefetch, shopCatalogQuery } from "../lib/queries";

export const Route = createFileRoute("/index")({
  loader: ({ context }) => {
    prefetch(context.queryClient, shopCatalogQuery());
  },
  head: () => ({
    meta: [
      { title: "Index - acw" },
      {
        name: "description",
        content:
          "Every page on acw.rest, rendered from the same index as /llms.txt.",
      },
    ],
  }),
  component: IndexPage,
});
