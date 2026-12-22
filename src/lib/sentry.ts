import { createEffect } from "solid-js";

import { setSentryUser } from "./sentry-client";

export interface SentryAccount {
  id: string;
  name: string;
  email: string;
}

/** Keeps Sentry's browser user context in sync with the signed-in account. */
export function syncSentryUser(
  account: () => SentryAccount | null | undefined,
) {
  createEffect(account, (user) => {
    setSentryUser(
      user ? { id: user.id, email: user.email, username: user.name } : null,
    );
  });
}
