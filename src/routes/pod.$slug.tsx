import { createFileRoute } from "@tanstack/solid-router";

import PodEpisodePage from "../components/PodEpisodePage";
import { pageHead } from "../lib/meta";
import { getPodEpisode } from "../lib/pod";

export const Route = createFileRoute("/pod/$slug")({
  head: ({ params }) => {
    const episode = getPodEpisode(params.slug);
    return episode
      ? pageHead(`${episode.title} - Pod - acw`, episode.dek)
      : pageHead("Not found - Pod - acw", "That episode is not here.");
  },
  component: PodEpisodeRoute,
});

function PodEpisodeRoute() {
  const params = Route.useParams();
  return <PodEpisodePage slug={params().slug} />;
}
