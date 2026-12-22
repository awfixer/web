// Shared admin policy helpers. Kept pure so server reads and UI gates agree.

export function parseList(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function isAdminAccount(input: {
  userId?: string | null;
  role?: string | null;
  adminUserIds?: readonly string[];
}): boolean {
  if (input.userId && input.adminUserIds?.includes(input.userId)) {
    return true;
  }
  return (input.role ?? "")
    .split(",")
    .map((role) => role.trim().toLowerCase())
    .includes("admin");
}
