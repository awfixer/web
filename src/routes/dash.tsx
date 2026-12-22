import { Outlet, createFileRoute, redirect } from "@tanstack/solid-router";

import { loginHref, mfaHref } from "../lib/hosts";
import { accountQuery } from "../lib/queries";
import {
  currentHostname,
  currentPublicPageUrl,
} from "../lib/runtime-url";

// Layout guard for the merged dashboard. The middleware enforces the same
// rules on dash.acw.rest before SSR; this guard covers client-side navigation
// and local development (/dash/* on localhost).
export const Route = createFileRoute("/dash")({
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
  component: () => <Outlet />,
});
