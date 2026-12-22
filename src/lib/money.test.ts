import { describe, expect, test } from "vitest";

import { formatMoney } from "./money";

describe("formatMoney", () => {
  test("formats with Intl using the requested currency", () => {
    expect(formatMoney(12.5, "usd")).toBe(
      new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "USD",
      }).format(12.5),
    );
  });

  test("uppercases the currency code before formatting", () => {
    expect(formatMoney(10, "eur")).toBe(formatMoney(10, "EUR"));
  });

  test("falls back to a plain upper-cased code and fixed amount for invalid currencies", () => {
    expect(formatMoney(12.5, "not a currency")).toBe("NOT A CURRENCY 12.50");
  });
});
