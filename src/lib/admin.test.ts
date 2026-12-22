import { describe, expect, test } from "vitest";

import { isAdminAccount, parseList } from "./admin";

describe("admin policy helpers", () => {
  test("parses comma-separated lists", () => {
    expect(parseList("user_1, user_2 ,, user_3")).toEqual([
      "user_1",
      "user_2",
      "user_3",
    ]);
    expect(parseList(undefined)).toEqual([]);
  });

  test("recognizes admin roles, multi-roles, and admin user ids", () => {
    expect(isAdminAccount({ role: "admin" })).toBe(true);
    expect(isAdminAccount({ role: "user,admin" })).toBe(true);
    expect(isAdminAccount({ role: "user" })).toBe(false);
    expect(isAdminAccount({ role: "user", userId: "u1", adminUserIds: ["u1"] })).toBe(
      true,
    );
    expect(isAdminAccount({ role: null })).toBe(false);
  });
});
