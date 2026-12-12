import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

const callbackPayload = z.object({
  "request-id": z.string().trim().min(8).max(120),
  status: z.enum(["success", "fail"]),
  response: z.string().max(2000).optional().default(""),
}).passthrough();

function validWebhookKey(supplied: string | null, expected: string | undefined): boolean {
  if (!supplied || !expected || expected.length < 32) return false;
  const suppliedBytes = Buffer.from(supplied, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

export const Route = createFileRoute("/api/public/arewabundle-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expectedKey = process.env["AREWABUNDLE_WEBHOOK_SECRET"];
        const suppliedKey = new URL(request.url).searchParams.get("key");
        if (!expectedKey || expectedKey.length < 32) {
          return new Response("Webhook is not configured", { status: 503 });
        }
        if (!validWebhookKey(suppliedKey, expectedKey)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const raw = await request.text();
        if (Buffer.byteLength(raw, "utf8") > 16_384) {
          return new Response("Payload too large", { status: 413 });
        }

        let parsed: z.infer<typeof callbackPayload>;
        try {
          parsed = callbackPayload.parse(JSON.parse(raw));
        } catch {
          return new Response("Invalid Arewabundle callback payload", { status: 400 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: campaignPurchase, error: campaignLookupError } = await (supabaseAdmin as any)
          .from("data_campaign_purchases")
          .select("id,reference,status")
          .eq("reference", parsed["request-id"])
          .maybeSingle();
        if (campaignLookupError) {
          console.error("Data campaign webhook lookup failed");
          return new Response("Campaign callback could not be reconciled; retry", { status: 503 });
        }
        if (campaignPurchase) {
          const settlement = parsed.status === "success"
            ? await (supabaseAdmin as any).rpc("data_campaign_finalize_success", {
                _purchase_id: campaignPurchase.id,
                _provider_txn: parsed["request-id"],
                _message: parsed.response || "Arewabundle callback confirmed successful campaign delivery.",
              })
            : await (supabaseAdmin as any).rpc("data_campaign_refund_purchase", {
                _purchase_id: campaignPurchase.id,
                _message: parsed.response || "Arewabundle callback confirmed failed campaign delivery.",
              });
          if (settlement.error || settlement.data?.success !== true) {
            console.error("Data campaign webhook settlement failed");
            return new Response("Campaign callback could not be settled; retry", { status: 500 });
          }
          return Response.json({ received: true, campaign_processed: true });
        }

        let data: unknown;
        let error: { message?: string } | null = null;
        if (parsed.status === "fail") {
          const { data: attempt, error: lookupError } = await (supabaseAdmin as any)
            .from("vtu_purchase_attempts")
            .select("data_drop_campaign_id")
            .eq("reference", parsed["request-id"])
            .eq("provider", "arewabundle")
            .maybeSingle();
          if (lookupError) error = lookupError;
          else if (attempt?.data_drop_campaign_id) {
            const result = await (supabaseAdmin as any).rpc("data_drop_refund_failed_slot", {
              _request_id: parsed["request-id"],
              _response: parsed.response,
            });
            data = result.data;
            error = result.error;
          } else {
            const result = await (supabaseAdmin as any).rpc("arewabundle_apply_webhook", {
              _request_id: parsed["request-id"],
              _status: parsed.status,
              _response: parsed.response,
            });
            data = result.data;
            error = result.error;
          }
        } else {
          const result = await (supabaseAdmin as any).rpc("arewabundle_apply_webhook", {
            _request_id: parsed["request-id"],
            _status: parsed.status,
            _response: parsed.response,
          });
          data = result.data;
          error = result.error;
        }

        if (error) {
          // Return a retryable response if the database could not safely apply
          // the callback (for example, the original wallet debit is missing).
          console.error("Arewabundle webhook reconciliation failed");
          return new Response("Callback could not be reconciled; retry", { status: 500 });
        }

        const result = data as { matched?: boolean; applied?: boolean } | null;
        if (!result?.matched) {
          // A valid provider callback that does not match a saved reference must
          // remain retryable instead of being silently acknowledged and lost.
          return new Response("No matching transaction; retry", { status: 503 });
        }

        // Do not disclose transaction/customer details to the provider.
        return Response.json({ received: true, processed: Boolean(result.applied) });
      },
    },
  },
});
