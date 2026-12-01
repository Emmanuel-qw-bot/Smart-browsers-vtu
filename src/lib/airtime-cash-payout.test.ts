import { describe, expect, it } from "vitest";
import { calculateAirtimeCashPayout } from "./airtime-cash-payout";

describe("authoritative airtime payout", () => {
  it("pays 800 naira for 1000 naira at the configured 20 percent fee", () => {
    expect(calculateAirtimeCashPayout(1000, 20)).toBe(800);
  });
  it("rounds down to whole naira", () => {
    expect(calculateAirtimeCashPayout(501, 20)).toBe(400);
  });
  it("rejects invalid amounts and fees instead of overpaying", () => {
    for (const [amount, fee] of [[-100, 20], [1000, -20], [1000, 100], [1000, NaN], [1.5, 20]]) {
      if (amount === undefined || fee === undefined) throw new Error("Missing test values");
      expect(() => calculateAirtimeCashPayout(amount, fee)).toThrow();
    }
  });
});