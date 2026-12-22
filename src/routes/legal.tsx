import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";

export const Route = createFileRoute("/legal")({
  component: LegalLayout,
});

function LegalLayout() {
  return <AppOutlet />;
}
