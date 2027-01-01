import { describe, expect, it, vi } from "vitest";
import { weeklyFlashBudget, weeklyFlashStage, readWeeklyDelivery, weeklyFlashPurchaseSchema } from "./weekly-flash";
import { dispatchWeeklyDelivery } from "./weekly-flash.server";

describe("Weekly Flash money rules", () => {
  it("reserves two ₦150 allowances for 66 of 500 payers at the ₦40 share", () => {
    expect(weeklyFlashBudget(500, 5000, 4000, 2, 15000)).toEqual({ cash: 2500000, slots: 66, reservedSubsidy: 1980000, grossContribution: 520000 });
  });
  it("reserves three allowances for 44 customers without increasing the budget", () => {
    expect(weeklyFlashBudget(500, 5000, 4000, 3, 15000).slots).toBe(44);
  });
  it("rejects a share above the pass payment", () => expect(() => weeklyFlashBudget(1, 5000, 6000, 2, 15000)).toThrow());
  it("opens exactly at the saved drop time and ends at the saved close time", () => {
    expect(weeklyFlashStage(true, "2027-01-04T07:00:00Z", "2027-01-08T18:00:00Z", "2027-01-10T22:59:00Z", Date.parse("2027-01-08T18:00:00Z"))).toBe("flash");
    expect(weeklyFlashStage(true, "2027-01-04T07:00:00Z", "2027-01-08T18:00:00Z", "2027-01-10T22:59:00Z", Date.parse("2027-01-10T22:59:00Z"))).toBe("ended");
  });
  it("requires a selected plan for flash purchases", () => {
    expect(weeklyFlashPurchaseSchema.safeParse({ purchaseType: "flash", planId: null, phone: "08012345678", requestId: "00000000-0000-4000-8000-000000000001" }).success).toBe(false);
  });
  it("never treats HTTP success alone or an error-body claim as delivery", () => {
    expect(readWeeklyDelivery(true, {})).toBe("uncertain");
    expect(readWeeklyDelivery(false, { status: "success" })).toBe("uncertain");
    expect(readWeeklyDelivery(false, { status: "fail" })).toBe("uncertain");
  });
});

describe("Weekly Flash provider dispatch", () => {
  const hooks = () => ({ claim: vi.fn().mockResolvedValue(true), authenticate: vi.fn().mockResolvedValue("test-token"), send: vi.fn().mockResolvedValue(Response.json({status:"success"})), settle: vi.fn().mockResolvedValue(true) });
  it("does not resend an already-claimed request", async () => {
    const h=hooks(); h.claim.mockResolvedValue(false);
    expect(await dispatchWeeklyDelivery(h)).toBe("pending"); expect(h.send).not.toHaveBeenCalled();
  });
  it("records a confirmed delivery once", async () => {
    const h=hooks(); expect(await dispatchWeeklyDelivery(h)).toBe("delivered"); expect(h.settle).toHaveBeenCalledWith("successful"); expect(h.send).toHaveBeenCalledTimes(1);
  });
  it("holds the debit after a provider timeout", async () => {
    const h=hooks(); h.send.mockRejectedValue(new Error("timeout"));
    expect(await dispatchWeeklyDelivery(h)).toBe("pending"); expect(h.settle).toHaveBeenCalledWith("uncertain"); expect(h.settle).not.toHaveBeenCalledWith("refunded");
  });
  it("refunds a confirmed failure", async () => {
    const h=hooks(); h.send.mockResolvedValue(Response.json({status:"fail"}));
    expect(await dispatchWeeklyDelivery(h)).toBe("refunded"); expect(h.settle).toHaveBeenCalledWith("refunded");
  });
  it("refunds authentication failure before any provider purchase was sent", async () => {
    const h=hooks(); h.authenticate.mockRejectedValue(new Error("unavailable"));
    expect(await dispatchWeeklyDelivery(h)).toBe("refunded"); expect(h.send).not.toHaveBeenCalled(); expect(h.settle).toHaveBeenCalledWith("refunded");
  });
  it("keeps a confirmed success held if recording fails, without refunding", async () => {
    const h=hooks(); h.settle.mockResolvedValue(false);
    expect(await dispatchWeeklyDelivery(h)).toBe("pending"); expect(h.settle).not.toHaveBeenCalledWith("refunded");
  });
});
