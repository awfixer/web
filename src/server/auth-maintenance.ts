import "server-only";

import { and, eq, isNull, lt, notInArray } from "drizzle-orm";
import { env } from "virtual:solid-env/server";

import { authDb } from "../lib/auth-db";
import { passkey, user } from "../lib/auth-schema";
import { sendMfaRequiredEmail } from "../lib/email";
import { unverifiedCutoff } from "../lib/maintenance";

const REMINDER_BATCH_SIZE = 100;

export { UNVERIFIED_ACCOUNT_TTL_MS, unverifiedCutoff } from "../lib/maintenance";

export async function deleteUnverifiedAccounts(
  now = new Date(),
): Promise<string[]> {
  const cutoff = unverifiedCutoff(now);
  const deleted = await authDb
    .delete(user)
    .where(and(eq(user.emailVerified, false), lt(user.createdAt, cutoff)))
    .returning({ id: user.id });
  return deleted.map((row) => row.id);
}

export async function sendMfaRequirementReminders(): Promise<number> {
  const usersWithPasskeys = authDb
    .select({ userId: passkey.userId })
    .from(passkey);
  const recipients = await authDb
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(
      and(
        eq(user.emailVerified, true),
        isNull(user.mfaReminderSentAt),
        notInArray(user.id, usersWithPasskeys),
      ),
    )
    .limit(REMINDER_BATCH_SIZE);

  const url = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/mfa`;
  let sent = 0;
  for (const recipient of recipients) {
    const delivered = await sendMfaRequiredEmail({
      to: recipient.email,
      name: recipient.name,
      url,
      idempotencyKey: `mfa-required/${recipient.id}`,
    });
    if (!delivered) continue;
    await authDb
      .update(user)
      .set({ mfaReminderSentAt: new Date() })
      .where(eq(user.id, recipient.id));
    sent += 1;
  }
  return sent;
}

export async function runAuthMaintenance(now = new Date()) {
  // Each half is isolated: a failed delete query must not skip MFA reminder
  // emails (and vice versa) — the next cron run retries both.
  const deletedIds = await deleteUnverifiedAccounts(now).catch((error) => {
    console.error("[auth-maintenance] deleteUnverifiedAccounts failed", error);
    return [] as string[];
  });
  const remindersSent = await sendMfaRequirementReminders().catch((error) => {
    console.error("[auth-maintenance] sendMfaRequirementReminders failed", error);
    return 0;
  });
  return { deletedIds, remindersSent };
}
