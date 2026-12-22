import { createFileRoute } from "@tanstack/solid-router";

import NoiseHomePage from "../components/NoiseHomePage";
import { noiseHomeQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/noise/")({
  loader: ({ context }) => {
    prefetch(context.queryClient, noiseHomeQuery());
  },
  head: () => ({
    meta: [
      { title: "Noise - acw" },
      {
        name: "description",
        content:
          "Noise: dispatches, blog posts, and yelling at the interwebs from acw.",
      },
    ],
  }),
  component: NoiseHomePage,
});
