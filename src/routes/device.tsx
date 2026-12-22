import { createFileRoute, redirect } from "@tanstack/solid-router";

import DevicePage from "../components/DevicePage";
import { loginHref, mfaHref } from "../lib/hosts";
import { pageHead } from "../lib/meta";
import { accountQuery } from "../lib/queries";
import {
  currentHostname,
  currentPublicPageUrl,
} from "../lib/runtime-url";

function searchString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export const Route = createFileRoute("/device")({
  validateSearch: (search: Record<string, unknown>) => ({
    user_code: searchString(search.user_code),
  }),
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    const host = currentHostname();
    const target = currentPublicPageUrl();
    if (!account) {
      throw redirect({ href: loginHref(target, host) });
    }
    if (!account.mfaVerified) {
      throw redirect({ href: mfaHref({ redirect: target }, host) });
    }
    if (!account.stepUpFresh) {
      throw redirect({
        href: mfaHref({ stepup: true, redirect: target }, host),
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
