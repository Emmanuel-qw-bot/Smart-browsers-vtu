import { z } from "zod";

export const weeklyFlashPurchaseSchema = z.object({
  purchaseType: z.enum(["guaranteed", "flash"]),
  planId: z.string().uuid().nullable(),
  phone: z.string().trim().min(10).max(20),
  requestId: z.string().uuid(),
}).refine(d => d.purchaseType !== "flash" || d.planId !== null, {
  message: "Choose a promo plan.", path: ["planId"],
});

export function weeklyFlashBudget(payers: number, fee: number, share: number, allowances: number, maxLoss: number) {
  if (![payers, fee, share, allowances, maxLoss].every(Number.isSafeInteger) ||
      payers < 0 || fee <= 0 || share < 0 || share > fee || allowances < 1 || maxLoss <= 0) {
    throw new Error("Invalid weekly budget.");
  }
  const cash = payers * fee;
  const slots = Math.floor(payers * share / (allowances * maxLoss));
  return { cash, slots, reservedSubsidy: slots * allowances * maxLoss, grossContribution: cash - slots * allowances * maxLoss };
}

export function weeklyFlashStage(enabled: boolean, opens: string, drop: string, closes: string, now = Date.now()) {
  if (!enabled) return "paused";
  if (now < Date.parse(opens)) return "upcoming";
  if (now >= Date.parse(closes)) return "ended";
  return now < Date.parse(drop) ? "joining" : "flash";
}

export function readWeeklyDelivery(httpOk: boolean, body: unknown): "successful" | "failed" | "uncertain" {
  if (!body || typeof body !== "object" || !("status" in body)) return "uncertain";
  if (httpOk && body.status === "success") return "successful";
  // Conflicting/transport errors are never evidence of a final failure.
  if (httpOk && body.status === "fail") return "failed";
  return "uncertain";
}
