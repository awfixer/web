import { createFileRoute, redirect } from "@tanstack/solid-router";

// /account retired: the dashboard lives at dash.acw.rest (production requests
// are redirected by the middleware before this route; local development lands
// on /dash).
export const Route = createFileRoute("/account")({
  beforeLoad: () => {
    throw redirect({ to: "/dash" });
  },
  component: () => null,
});
