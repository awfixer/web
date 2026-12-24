const rawNavItems = [
  { to: "/", label: "1. Home", title: "Home" },
  { to: "/doohickeys", label: "2. Doohickeys", title: "Doohickeys" },
  { to: "/noise", label: "3. Noise", title: "Noise" },
  { to: "/places", label: "4. Places", title: "Places" },
  {
    to: "/things",
    label: "5. Curated Consumerism",
    title: "Curated Consumerism",
  },
  { to: "/pod", label: "6. Pod", title: "Pod" },
  { to: "/cart", label: "7. Cart", title: "Cart" },
  { to: "/credits", label: "8. Credits", title: "Credits" },
  { to: "/who", label: "9. Who is ACW", title: "Who is ACW" },
] as const;

const rawDashNavItems = [
  { to: "/dash", label: "1. Overview", title: "Overview" },
  { to: "/dash/shop", label: "2. Shop", title: "Shop" },
  { to: "/dash/subscriptions", label: "3. Subscriptions", title: "Subscriptions" },
  { to: "/dash/connections", label: "4. Connections", title: "Connections" },
  { to: "/dash/bot", label: "5. Bot", title: "Bot" },
  { to: "/dash/notifications", label: "6. Notifications", title: "Notifications" },
  { to: "/dash/security", label: "7. Security", title: "Security" },
  { to: "/dash/developer", label: "8. Developer", title: "Developer" },
  { to: "/dash/admin", label: "9. Admin", title: "Admin" },
] as const;

export type NavTo =
  | (typeof rawNavItems)[number]["to"]
  | (typeof rawDashNavItems)[number]["to"];

export interface NavItem {
  to: NavTo;
  label: string;
  title: string;
  index: number;
  /** Container rotation that brings this label to the left-hand indicator. */
  angle: number;
  /** The label's own rotation around the wheel's centre. */
  slot: number;
}

function withAngles(
  items: ReadonlyArray<{ to: NavTo; label: string; title: string }>,
): NavItem[] {
  const slotSize = 360 / items.length;
  return items.map((item, index) => ({
    ...item,
    index,
    angle: 90 - index * slotSize,
    slot: index * slotSize - 90,
  }));
}

export const navItems: NavItem[] = withAngles(rawNavItems);

export const dashNavItems: NavItem[] = withAngles(rawDashNavItems);

export function navItemForPath(pathname: string): NavItem | undefined {
  const normalized = pathname === "/index" ? "/" : pathname;
  return navItems.find(
    (item) =>
      normalized === item.to ||
      (item.to !== "/" && normalized.startsWith(`${item.to}/`)),
  );
}

export function dashNavItemForPath(pathname: string): NavItem | undefined {
  return dashNavItems.find(
    (item) =>
      pathname === item.to ||
      (item.to !== "/dash" && pathname.startsWith(`${item.to}/`)),
  );
}

export function navTitleForPath(pathname: string): string {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/login") return "Sign in";
  if (normalized === "/signup") return "Sign up";
  if (normalized === "/index") return "Index";
  if (normalized === "/legal" || normalized.startsWith("/legal/")) {
    return "Legal";
  }
  if (normalized === "/pages" || normalized.startsWith("/pages/")) {
    return "Pages";
  }
  if (normalized === "/support") return "Support";
  return navItemForPath(pathname)?.title ?? "acw";
}

export function dashTitleForPath(pathname: string): string {
  if (pathname === "/dash" || pathname === "/dash/") return "Overview";
  return dashNavItemForPath(pathname)?.title ?? "Dashboard";
}

export function nearestEquivalentAngle(from: number, target: number): number {
  return target + 360 * Math.round((from - target) / 360);
}

export function nearestNavItem(
  angle: number,
  items: NavItem[] = navItems,
): {
  item: NavItem;
  angle: number;
} {
  let best = items[0]!;
  let bestAngle = nearestEquivalentAngle(angle, best.angle);
  let bestDistance = Math.abs(bestAngle - angle);

  for (const item of items) {
    const candidate = nearestEquivalentAngle(angle, item.angle);
    const distance = Math.abs(candidate - angle);
    if (distance < bestDistance) {
      best = item;
      bestAngle = candidate;
      bestDistance = distance;
    }
  }

  return { item: best, angle: bestAngle };
}
