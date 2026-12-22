import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";

export const Route = createFileRoute("/places")({
  component: PlacesLayout,
});

function PlacesLayout() {
  return <AppOutlet />;
}
