import { describe, expect, test } from "vitest";

import { routeCssKey } from "./route-css";

describe("routeCssKey", () => {
  test("maps every auth route to the auth stylesheet", () => {
    expect(routeCssKey("/login")).toBe("auth");
    expect(routeCssKey("/signup")).toBe("auth");
    expect(routeCssKey("/mfa")).toBe("auth");
    expect(routeCssKey("/device")).toBe("auth");
    expect(routeCssKey("/one-time-token")).toBe("auth");
  });

  test("maps nested and trailing-slash paths consistently", () => {
    expect(routeCssKey("/")).toBe("home");
    expect(routeCssKey("/noise/")).toBe("noise");
    expect(routeCssKey("/noise/post-slug")).toBe("noise");
    expect(routeCssKey("/pod/episode")).toBe("pod");
    expect(routeCssKey("/doohickeys")).toBe("things");
    expect(routeCssKey("/things")).toBe("shop");
    expect(routeCssKey("/things/item/thing")).toBe("shop");
    expect(routeCssKey("/cart")).toBe("shop");
    expect(routeCssKey("/support/")).toBe("support");
    expect(routeCssKey("/account")).toBe("account");
    expect(routeCssKey("/unknown")).toBeUndefined();
  });
});
