import { createFileRoute, redirect } from "@tanstack/solid-router";

import DevicePage from "../components/DevicePage";
import { pageHead } from "../lib/meta";
import { accountQuery } from "../lib/queries";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/device")({
  validateSearch: (search: Record<string, unknown>) => ({
    user_code: searchString(search.user_code),
  }),
  beforeLoad: async ({ context, location }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
  },
  head: () =>
    pageHead(
      "Authorize a device - acw",
      "Approve or deny a device authorization request for your acw account.",
    ),
  component: DeviceRoute,
});

function DeviceRoute() {
  const search = Route.useSearch();
  return <DevicePage initialCode={search().user_code} />;
}
