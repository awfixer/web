import { createFileRoute } from "@tanstack/solid-router";

import PodEpisodePage from "../components/PodEpisodePage";
import { pageHead } from "../lib/meta";
import { getPodEpisode, podEpisodeState } from "../lib/pod";

export const Route = createFileRoute("/pod/$slug")({
  head: ({ params }) => {
    const episode = getPodEpisode(params.slug);
    if (!episode) {
      return pageHead("Not found - Pod - acw", "That episode is not here.");
    }
    const kicker =
      episode.kind === "trailer"
        ? "The trailer for [the podcast]: "
        : `[the podcast], episode ${episode.number}: `;
    return pageHead(
      `${episode.title} - Pod - acw`,
      `${kicker}${episode.dek} ${podEpisodeState(episode)}.`,
    );
  },
  component: PodEpisodeRoute,
});

function PodEpisodeRoute() {
  const params = Route.useParams();
  return <PodEpisodePage slug={params().slug} />;
}
