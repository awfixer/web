import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";

export const Route = createFileRoute("/pages")({
  component: PagesLayout,
});

function PagesLayout() {
  return <AppOutlet />;
}
