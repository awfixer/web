import { GET } from "@solidjs/web/server-functions";

import { requireStepUpAccount } from "../server/account";
import {
  findNotificationPreferences,
  upsertNotificationPreferences,
} from "./notification-db";

export interface NotificationPreferences {
  productUpdates: boolean;
  newsletter: boolean;
  podUpdates: boolean;
}

export const defaultNotificationPreferences: NotificationPreferences = {
  productUpdates: false,
  newsletter: false,
  podUpdates: false,
};

function toBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export const getNotificationPreferences = GET(
  async (): Promise<NotificationPreferences> => {
    "use server";
    const account = await requireStepUpAccount();
    return (
      (await findNotificationPreferences(account.id)) ??
      defaultNotificationPreferences
    );
  },
);

export async function updateNotificationPreferences(input: {
  productUpdates: boolean;
  newsletter: boolean;
  podUpdates: boolean;
}): Promise<NotificationPreferences> {
  "use server";
  const account = await requireStepUpAccount();
  const preferences: NotificationPreferences = {
    productUpdates: toBoolean(
      input?.productUpdates,
      defaultNotificationPreferences.productUpdates,
    ),
    newsletter: toBoolean(
      input?.newsletter,
      defaultNotificationPreferences.newsletter,
    ),
    podUpdates: toBoolean(
      input?.podUpdates,
      defaultNotificationPreferences.podUpdates,
    ),
  };
  await upsertNotificationPreferences(account.id, preferences);
  return preferences;
}
