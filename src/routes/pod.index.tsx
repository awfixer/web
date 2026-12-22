import { createFileRoute } from "@tanstack/solid-router";

import PodHomePage from "../components/PodHomePage";
import { pageHead } from "../lib/meta";
import { podShow } from "../lib/pod";

export const Route = createFileRoute("/pod/")({
  head: () =>
    pageHead(
      "Pod - acw",
      `${podShow.lede} A ten-part limited series: ${podShow.facts[2]}.`,
    ),
  component: PodHomePage,
});
