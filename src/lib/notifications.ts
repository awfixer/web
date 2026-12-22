import { GET } from "@solidjs/web/server-functions";

import { requireAccount } from "../server/account";
import {
  findNotificationPreferences,
  upsertNotificationPreferences,
} from "./notification-db";

export interface NotificationPreferences {
  productUpdates: boolean;
  newsletter: boolean;
}

export const defaultNotificationPreferences: NotificationPreferences = {
  productUpdates: false,
  newsletter: false,
};

function toBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export const getNotificationPreferences = GET(
  async (): Promise<NotificationPreferences> => {
    "use server";
    const account = await requireAccount();
    return (
      (await findNotificationPreferences(account.id)) ??
      defaultNotificationPreferences
    );
  },
);

export async function updateNotificationPreferences(input: {
  productUpdates: boolean;
  newsletter: boolean;
}): Promise<NotificationPreferences> {
  "use server";
  const account = await requireAccount();
  const preferences: NotificationPreferences = {
    productUpdates: toBoolean(
      input?.productUpdates,
      defaultNotificationPreferences.productUpdates,
    ),
    newsletter: toBoolean(
      input?.newsletter,
      defaultNotificationPreferences.newsletter,
    ),
  };
  await upsertNotificationPreferences(account.id, preferences);
  return preferences;
}
