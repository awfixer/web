import { createFileRoute } from "@tanstack/solid-router";

import VerifyPage from "../components/VerifyPage";
import { pageHead } from "../lib/meta";
import { searchString } from "../lib/search";

export const Route = createFileRoute("/verify")({
  validateSearch: (search: Record<string, unknown>) => ({
    result: searchString(search.result),
    tier: searchString(search.tier),
    code: searchString(search.code),
  }),
  head: () =>
    pageHead(
      "Discord verification - acw",
      "Verify your acw.rest account for the Discord server and sync your subscriber roles.",
    ),
  component: VerifyRoute,
});

function VerifyRoute() {
  const search = Route.useSearch();
  return (
    <VerifyPage
      result={search().result}
      tier={search().tier}
      code={search().code}
    />
  );
}
