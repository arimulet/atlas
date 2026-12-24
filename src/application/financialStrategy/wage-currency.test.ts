import { describe, expect, it } from "vitest";
import { convertWageCurrency } from "./wage-currency.js";

const rates = [
  { currencyName: "zl", currencyRate: 1 },
  { currencyName: "u$s", currencyRate: 4 }
];

describe("convertWageCurrency", () => {
  it("converts between currencies through their base rates", () => {
    expect(convertWageCurrency(40_000, "zl", "u$s", rates)).toBe(10_000);
    expect(convertWageCurrency(10_000, "u$s", "zl", rates)).toBe(40_000);
  });

  it("keeps wages already in the club currency", () => {
    expect(convertWageCurrency(10_000, "u$s", "u$s", [])).toBe(10_000);
  });

  it("rejects wages without a known rate", () => {
    expect(convertWageCurrency(10_000, "??", "u$s", rates)).toBeNull();
  });
});
