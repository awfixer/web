const rawNavItems = [
  { to: "/", label: "1. Home", title: "Home" },
  { to: "/things", label: "2. Things", title: "Things" },
  { to: "/noise", label: "3. Noise", title: "Noise" },
  { to: "/places", label: "4. Places", title: "Places" },
  { to: "/shop", label: "5. Shop", title: "Shop" },
  { to: "/pod", label: "6. Pod", title: "Pod" },
  { to: "/cart", label: "7. Cart", title: "Cart" },
  { to: "/credits", label: "8. Credits", title: "Credits" },
  { to: "/who", label: "9. Who is ACW", title: "Who is ACW" },
] as const;

export type NavTo = (typeof rawNavItems)[number]["to"];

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

const navSlotSize = 360 / rawNavItems.length;

export const navItems: NavItem[] = rawNavItems.map((item, index) => ({
  ...item,
  index,
  angle: 90 - index * navSlotSize,
  slot: index * navSlotSize - 90,
}));

export function navItemForPath(pathname: string): NavItem | undefined {
  const normalized = pathname === "/index" ? "/" : pathname;
  return navItems.find(
    (item) =>
      normalized === item.to ||
      (item.to !== "/" && normalized.startsWith(`${item.to}/`)),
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

export function nearestEquivalentAngle(from: number, target: number): number {
  return target + 360 * Math.round((from - target) / 360);
}

export function nearestNavItem(angle: number): {
  item: NavItem;
  angle: number;
} {
  let best = navItems[0]!;
  let bestAngle = nearestEquivalentAngle(angle, best.angle);
  let bestDistance = Math.abs(bestAngle - angle);

  for (const item of navItems) {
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
