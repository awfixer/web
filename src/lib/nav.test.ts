import { describe, expect, test } from "vitest";

import {
  dashNavItemForPath,
  dashNavItems,
  dashTitleForPath,
  nearestEquivalentAngle,
  nearestNavItem,
  navItemForPath,
  navItems,
  navTitleForPath,
} from "./nav";

describe("nav map", () => {
  test("has unique routes and nine 40-degree slots", () => {
    expect(navItems).toHaveLength(9);
    expect(new Set(navItems.map((item) => item.to)).size).toBe(navItems.length);
    expect(navItems[0]).toMatchObject({ to: "/", angle: 90, slot: -90 });
    expect(navItems[1]).toMatchObject({
      to: "/doohickeys",
      angle: 50,
      slot: -50,
    });
    expect(navItems[4]).toMatchObject({
      to: "/things",
      title: "Curated Consumerism",
    });
    expect(navItems.find((item) => item.to === "/pod")).toMatchObject({
      label: "6. Pod",
      angle: -110,
      slot: 110,
    });
    for (const [index, item] of navItems.entries()) {
      expect(item.label).toBe(`${index + 1}. ${item.title}`);
    }
  });

  test("resolves nested routes and titles", () => {
    expect(navItemForPath("/places/4chan")?.to).toBe("/places");
    expect(navItemForPath("/pod/trailer")?.to).toBe("/pod");
    expect(navItemForPath("/doohickeys")?.to).toBe("/doohickeys");
    expect(navItemForPath("/things/item/a-thing")?.to).toBe("/things");
    expect(navTitleForPath("/things")).toBe("Curated Consumerism");
    expect(navTitleForPath("/doohickeys")).toBe("Doohickeys");
    expect(navItemForPath("/index")?.to).toBe("/");
    expect(navItemForPath("/login")).toBeUndefined();
    expect(navTitleForPath("/login")).toBe("Sign in");
    expect(navTitleForPath("/signup")).toBe("Sign up");
    expect(navTitleForPath("/pod/trailer")).toBe("Pod");
    expect(navTitleForPath("/index")).toBe("Index");
    expect(navTitleForPath("/legal/privacy")).toBe("Legal");
    expect(navTitleForPath("/pages/thing")).toBe("Pages");
    expect(navTitleForPath("/support")).toBe("Support");
    expect(navTitleForPath("/unknown")).toBe("acw");
  });

  test("has nine 40-degree dashboard slots including subscriptions", () => {
    expect(dashNavItems).toHaveLength(9);
    expect(new Set(dashNavItems.map((item) => item.to)).size).toBe(9);
    expect(dashNavItems[0]).toMatchObject({ to: "/dash", angle: 90, slot: -90 });
    expect(
      dashNavItems.find((item) => item.to === "/dash/subscriptions"),
    ).toMatchObject({
      label: "3. Subscriptions",
      angle: 10,
      slot: -10,
    });
    expect(dashNavItemForPath("/dash/subscriptions")?.title).toBe(
      "Subscriptions",
    );
    expect(dashTitleForPath("/dash/subscriptions")).toBe("Subscriptions");
  });

  test("snaps rotation to the nearest nav item without spinning", () => {
    expect(nearestEquivalentAngle(450, 90)).toBe(450);
    expect(nearestNavItem(80)).toMatchObject({
      item: { to: "/" },
      angle: 90,
    });
    expect(nearestNavItem(44)).toMatchObject({
      item: { to: "/doohickeys" },
      angle: 50,
    });
  });
});
