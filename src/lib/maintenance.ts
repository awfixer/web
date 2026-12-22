export const UNVERIFIED_ACCOUNT_TTL_MS = 24 * 60 * 60 * 1000;

export function unverifiedCutoff(now: Date): Date {
  return new Date(now.getTime() - UNVERIFIED_ACCOUNT_TTL_MS);
}
