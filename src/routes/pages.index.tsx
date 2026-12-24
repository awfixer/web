import { createFileRoute, redirect } from "@tanstack/solid-router";

// /pages is a namespace for direct-link marketing pages only; the bare URL
// points visitors at the shop instead of showing a directory.
export const Route = createFileRoute("/pages/")({
  beforeLoad: () => {
    throw redirect({ to: "/things" });
  },
  component: () => null,
});
