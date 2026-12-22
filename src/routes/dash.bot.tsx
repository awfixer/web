import { createFileRoute } from "@tanstack/solid-router";

import BotPage from "../components/BotPage";
import { pageHead } from "../lib/meta";
import { botDashboardQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/dash/bot")({
  loader: ({ context }) => {
    prefetch(context.queryClient, botDashboardQuery());
  },
  head: () =>
    pageHead(
      "Bot - acw dashboard",
      "Kingdombot status, Discord server membership, and Spotify now playing.",
    ),
  component: BotPage,
});
