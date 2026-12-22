import { createFileRoute } from "@tanstack/solid-router";

import NoisePostPage from "../components/NoisePostPage";
import { pageHead } from "../lib/meta";
import { noisePostQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/noise/$slug")({
  loader: ({ context, params }) => {
    prefetch(context.queryClient, noisePostQuery(params.slug));
  },
  head: () =>
    pageHead(
      "Noise - acw",
      "A dispatch from Noise: acw yelling at the interwebs.",
    ),
  component: NoisePostRoute,
});

function NoisePostRoute() {
  const params = Route.useParams();
  return <NoisePostPage slug={params().slug} />;
}
