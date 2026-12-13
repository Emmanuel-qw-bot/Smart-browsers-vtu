import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const payload = z.object({
  transaction_id: z.union([z.string(), z.number()]).transform(String),
  amount_paid: z.coerce.number().positive().max(10_000_000),
  settlement_amount: z.coerce.number().positive().max(10_000_000).optional(),
  notification_status: z.string().optional(),
  transaction_status: z.string().optional(),
  receiver: z.object({ account_number: z.union([z.string(), z.number()]).transform(String) }),
}).passthrough();

export const Route = createFileRoute("/api/public/paymentpoint-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        const { loadCreds, verifyPaymentPointSignature } = await import("@/lib/paymentpoint.server");
        let creds;
        try { ({ creds } = await loadCreds()); } catch { return new Response("Unavailable", { status: 503 }); }
        if (!creds) return new Response("Not configured", { status: 503 });
        if (!verifyPaymentPointSignature(raw, request.headers.get("paymentpoint-signature"), creds.apiSecret)) {
          return new Response("Invalid signature", { status: 401 });
        }
        let parsed;
        try { parsed = payload.parse(JSON.parse(raw)); } catch { return new Response("Bad payload", { status: 400 }); }
        const ok = (parsed.transaction_status ?? "success").toLowerCase() === "success"
          && (parsed.notification_status ?? "payment_successful").toLowerCase() === "payment_successful";
        if (!ok) return Response.json({ received: true });
        const paidKobo = Math.round(parsed.amount_paid * 100);
        // Apply a 0.5% flat fee with no cap; the wallet receives 99.5% of the payment.
        const calculatedFeeKobo = Math.round(paidKobo * 0.005);
        const creditKobo = Math.max(0, paidKobo - calculatedFeeKobo);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await (supabaseAdmin.rpc as unknown as (n: string, a: object) => Promise<{ error: unknown }>)("credit_paymentpoint_deposit", {
          _transaction_id: parsed.transaction_id, _account_number: parsed.receiver.account_number,
          _amount_paid_kobo: paidKobo, _credited_kobo: Math.min(creditKobo, paidKobo),
        });
        if (error) { console.error("PaymentPoint credit failed"); return new Response("Retry", { status: 500 }); }
        return Response.json({ received: true });
      },
    },
  },
});
