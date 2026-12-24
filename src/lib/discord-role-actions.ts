import { requireStepUpAccount } from "../server/account";
import {
  clearDiscordRoleConnectionForUser,
  findLinkedIdentityByUserId,
  getDiscordRoleStatus,
  syncDiscordRoleConnectionForUser,
} from "../server/discord-role";
import type { DiscordRoleStatus } from "./discord-role";

export interface DiscordRoleSyncResult {
  ok: boolean;
  status: DiscordRoleStatus;
  error: string | null;
}

/** Dashboard "Sync now": re-check the subscription and push Discord roles. */
export async function syncDiscordRoleConnectionNow(): Promise<DiscordRoleSyncResult> {
  "use server";
  const account = await requireStepUpAccount();
  const outcome = await syncDiscordRoleConnectionForUser(account.id);
  const linked = await findLinkedIdentityByUserId(account.id);
  const status = await getDiscordRoleStatus(linked?.discordId ?? null, account.id);
  switch (outcome.status) {
    case "synced":
      return { ok: true, status, error: null };
    case "not_configured":
      return {
        ok: false,
        status,
        error: "Discord verification is not configured on the site yet.",
      };
    case "reauth":
      return {
        ok: false,
        status,
        error:
          "Discord authorization expired or was revoked. Complete verification in Discord again.",
      };
    case "unlinked":
      return {
        ok: false,
        status,
        error:
          "No Discord verification is connected yet. Continue verification in Discord first.",
      };
    default:
      return {
        ok: false,
        status,
        error: "Could not update Discord roles right now. Try again in a moment.",
      };
  }
}

/**
 * Called before Better Auth removes the Discord account link: pushes zero
 * metadata so Discord removes linked roles, then deletes the stored tokens.
 */
export async function disconnectDiscordRoleConnection(): Promise<{ ok: true }> {
  "use server";
  const account = await requireStepUpAccount();
  await clearDiscordRoleConnectionForUser(account.id);
  return { ok: true };
}
