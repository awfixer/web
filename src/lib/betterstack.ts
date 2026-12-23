import { createEffect } from "solid-js";

import { setBetterStackUser } from "./betterstack-client";

export interface BetterStackAccount {
  id: string;
  name: string;
  email: string;
}

/** Keeps Better Stack's browser user context in sync with the account. */
export function syncBetterStackUser(
  account: () => BetterStackAccount | null | undefined,
) {
  createEffect(account, (user) => {
    setBetterStackUser(user ?? null);
  });
}
