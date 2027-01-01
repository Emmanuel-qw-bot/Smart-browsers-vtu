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
  // An explicit "fail" is the provider's final rejection whatever the HTTP code
  // (same rule as Data Campaign). Anything else is never evidence of a final result.
  if (body.status === "fail") return "failed";
  return "uncertain";
}

// Only the provider's short human message is kept; never the whole reply.
export function weeklyProviderMessage(httpStatus: number, body: unknown) {
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const text = [record["message"], record["response"]].find(v => typeof v === "string" && v.trim().length > 0);
  return (typeof text === "string" ? text.trim() : `Arewabundle HTTP ${httpStatus}`).slice(0, 300);
}

// "uncertain" is held for the owner; "pending" only counts once it has been stuck for 10 minutes.
export function canResolveWeeklyPurchase(status: string, updatedAt: string, now = Date.now()) {
  if (status === "uncertain") return true;
  return status === "pending" && now - Date.parse(updatedAt) >= 10 * 60 * 1000;
}
