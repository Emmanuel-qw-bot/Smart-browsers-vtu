import { readWeeklyDelivery } from "./weekly-flash";

export type WeeklyDeliveryHooks = {
  claim: () => Promise<boolean>;
  authenticate: () => Promise<string>;
  send: (token: string) => Promise<Response>;
  settle: (status: "successful" | "uncertain" | "refunded") => Promise<boolean>;
};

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
    if (outcome === "successful") {
      return await hooks.settle("successful") ? "delivered" as const : "pending" as const;
    }
    if (outcome === "failed") {
      return await hooks.settle("refunded") ? "refunded" as const : "pending" as const;
    }
    await hooks.settle("uncertain");
    return "pending" as const;
  } catch {
    // Authentication failure is pre-send; a timeout after send keeps the debit.
    const settled = await hooks.settle(sent ? "uncertain" : "refunded").catch(() => false);
    return !sent && settled ? "refunded" as const : "pending" as const;
  }
}
