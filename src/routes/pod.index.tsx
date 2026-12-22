import { createFileRoute } from "@tanstack/solid-router";

import PodHomePage from "../components/PodHomePage";
import { pageHead } from "../lib/meta";

export const Route = createFileRoute("/pod/")({
  head: () =>
    pageHead(
      "Pod - acw",
      "[the podcast]: a show about the fine print, the paperwork that takes rights away, and the people who walked away clean.",
    ),
  component: PodHomePage,
});
