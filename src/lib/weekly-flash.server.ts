import { readWeeklyDelivery, weeklyProviderMessage } from "./weekly-flash";

export type WeeklySettlement = "successful" | "uncertain" | "refunded";
export type WeeklyDeliveryHooks = {
  claim: () => Promise<boolean>;
  authenticate: () => Promise<string>;
  send: (token: string) => Promise<Response>;
  settle: (status: WeeklySettlement, message: string) => Promise<boolean>;
};

const reason = (error: unknown) => (error instanceof Error ? error.message : "Unknown error").slice(0, 300);

// Durable dispatch claim precedes external I/O; there is no automatic resend.
export async function dispatchWeeklyDelivery(hooks: WeeklyDeliveryHooks) {
  if (!await hooks.claim()) return "pending" as const;
  let sent = false;
  try {
    const token = await hooks.authenticate();
    sent = true;
    const response = await hooks.send(token);
    const body: unknown = await response.json().catch(() => null);
    const outcome = readWeeklyDelivery(response.ok, body);
    const message = weeklyProviderMessage(response.status, body);
    if (outcome === "successful") {
      return await hooks.settle("successful", message) ? "delivered" as const : "pending" as const;
    }
    if (outcome === "failed") {
      return await hooks.settle("refunded", `Provider rejected: ${message}`) ? "refunded" as const : "pending" as const;
    }
    await hooks.settle("uncertain", `No final answer from provider: ${message}`);
    return "pending" as const;
  } catch (error) {
    // Failure before sending refunds; no reply after sending keeps the debit for review.
    const settled = await hooks.settle(
      sent ? "uncertain" : "refunded",
      sent ? `No reply from provider after sending: ${reason(error)}` : `Request was not sent: ${reason(error)}`,
    ).catch(() => false);
    return !sent && settled ? "refunded" as const : "pending" as const;
  }
}
