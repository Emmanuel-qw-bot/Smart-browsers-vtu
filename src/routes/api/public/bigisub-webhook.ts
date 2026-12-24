import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const settledEvent = z.object({
  event: z.literal("transaction.settled"),
  event_id: z.string().min(8).max(160),
  source: z.literal("bigisub"),
  test: z.boolean().optional(),
  data: z.object({
    reference: z.string().min(2).max(160),
    service: z.string(),
    status: z.enum(["successful", "failed"]),
    amount: z.string(),
    recipient: z.string(),
    channel: z.string().optional(),
  }),
}).passthrough();

function verifySignature(rawBody: string, timestamp: string | null, signature: string | null, secret: string | undefined) {
  if (!timestamp || !signature || !secret || !secret.startsWith("whsec_")) return false;
  const seconds = Number(timestamp);
  if (!Number.isInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  const supplied = signature.trim().toLowerCase();
  const expectedBytes = Buffer.from(expected, "hex");
  const suppliedBytes = Buffer.from(supplied, "hex");
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

export const Route = createFileRoute("/api/public/bigisub-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        if (Buffer.byteLength(rawBody, "utf8") > 16_384) return new Response("Payload too large", { status: 413 });
        if (!verifySignature(
          rawBody,
          request.headers.get("X-Timestamp"),
          request.headers.get("X-Signature"),
          process.env["BIGISUB_WEBHOOK_SECRET"],
        )) return new Response("Unauthorized", { status: 401 });

        let raw: unknown;
        try { raw = JSON.parse(rawBody); } catch { return new Response("Invalid JSON", { status: 400 }); }
        const parsed = settledEvent.safeParse(raw);
        if (!parsed.success) {
          // Other signed event types are not processed by this data-purchase receiver.
          const eventName = (raw as { event?: unknown } | null)?.event;
          if (eventName === "catalogue.changed") return Response.json({ received: true, ignored: true });
          return new Response("Unsupported Bigisub event", { status: 400 });
        }
        const event = parsed.data;
        if (event.test === true) return Response.json({ received: true, test: true });
        if (event.data.service !== "data") return Response.json({ received: true, ignored: true });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: attempt, error: lookupError } = await supabaseAdmin.from("vtu_purchase_attempts")
          .select("reference,user_id,amount_kobo,status,provider_reference,phone")
          .eq("provider", "bigisub")
          .eq("service", "data")
          .eq("provider_reference", event.data.reference)
          .maybeSingle();
        if (lookupError) return new Response("Could not look up purchase; retry", { status: 503 });
        if (!attempt) {
          // Data Flash Sale purchases use their own ledger and settlement RPCs.
          // Match only the provider reference saved from the original Bigisub response.
          const { data: campaignPurchase, error: campaignLookupError } = await (supabaseAdmin as any)
            .from("data_campaign_purchases")
            .select("id,phone,status,amount_kobo,provider_reference")
            .eq("provider_reference", event.data.reference)
            .maybeSingle();
          if (campaignLookupError) return new Response("Could not look up campaign purchase; retry", { status: 503 });
          if (!campaignPurchase) return new Response("No matching data purchase; retry", { status: 503 });
          const campaignCallbackAmount = Number(event.data.amount);
          const normalizeNigerianPhone = (value: string) => {
            let digits = value.replace(/\D/g, "");
            if (digits.startsWith("234") && digits.length === 13) digits = "0" + digits.slice(3);
            if (digits.length === 10) digits = "0" + digits;
            return digits;
          };
          const campaignCallbackPhone = normalizeNigerianPhone(event.data.recipient);
          if (!Number.isFinite(campaignCallbackAmount) || campaignCallbackAmount <= 0 ||
              campaignCallbackPhone !== normalizeNigerianPhone(String(campaignPurchase.phone))) {
            return new Response("Campaign settlement does not match saved purchase; review required", { status: 409 });
          }
          if (event.data.status === "successful") {
            const { data: settled, error: settleError } = await (supabaseAdmin as any).rpc("data_campaign_finalize_success", {
              _purchase_id: campaignPurchase.id,
              _provider_txn: event.data.reference,
              _message: "Bigisub signed settlement webhook confirmed successful campaign delivery.",
            });
            if (settleError || settled?.success !== true) {
              return new Response("Could not save campaign success; administrator review required", { status: 503 });
            }
            return Response.json({ received: true, campaign_processed: true });
          }
          const { data: refunded, error: refundError } = await (supabaseAdmin as any).rpc("data_campaign_refund_purchase", {
            _purchase_id: campaignPurchase.id,
            _message: "Bigisub signed settlement webhook confirmed failed campaign delivery.",
          });
          if (refundError || refunded?.success !== true) {
            return new Response("Campaign refund could not be verified; retry", { status: 503 });
          }
          return Response.json({ received: true, campaign_refunded: true });
        }
        const callbackAmount = Number(event.data.amount);
        const callbackPhone = event.data.recipient.replace(/\D/g, "");
        if (!Number.isFinite(callbackAmount) || callbackAmount <= 0 ||
            callbackPhone !== String(attempt.phone).replace(/\D/g, "")) {
          return new Response("Settlement does not match saved purchase; review required", { status: 409 });
        }

        const now = new Date().toISOString();
        if (event.data.status === "successful") {
          if (attempt.status === "refunded" || attempt.status === "refund_failed") {
            await supabaseAdmin.from("vtu_purchase_attempts").update({
              status: "uncertain",
              provider_message: "Bigisub sent a success correction after the customer refund was posted; administrator reconciliation required.",
              updated_at: now,
            }).eq("reference", attempt.reference);
            return Response.json({ received: true, review_required: true });
          }
          const { error } = await supabaseAdmin.from("vtu_purchase_attempts").update({
            status: "successful",
            provider_message: "Bigisub signed settlement webhook confirmed successful delivery.",
            updated_at: now,
          }).eq("reference", attempt.reference).in("status", ["pending", "uncertain", "debited", "successful"]);
          if (error) return new Response("Could not save successful settlement; retry", { status: 503 });
          return Response.json({ received: true, processed: true });
        }

        if (attempt.status === "refunded") return Response.json({ received: true, already_refunded: true });
        const amountKobo = Number(attempt.amount_kobo);
        if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) return new Response("Invalid saved purchase amount", { status: 500 });
        const { data: originalDebit, error: originalDebitError } = await supabaseAdmin.from("wallet_transactions")
          .select("wallet_type")
          .eq("reference", attempt.reference)
          .eq("category", "purchase")
          .maybeSingle();
        if (originalDebitError || !originalDebit) {
          return new Response("Original purchase wallet could not be verified; retry", { status: 503 });
        }
        const refundWalletType = originalDebit.wallet_type === "data" ? "data" : "airtime";
        const { error: refundError } = await supabaseAdmin.rpc("wallet_post_to_account", {
          _user_id: attempt.user_id,
          _wallet_type: refundWalletType,
          _category: "refund",
          _amount_kobo: amountKobo,
          _reference: `refund:${attempt.reference}`,
          _description: `Refund: Bigisub confirmed failed data delivery (${attempt.reference})`,
        });
        const posted = refundError ? null : await supabaseAdmin.from("wallet_transactions")
          .select("user_id,category,amount_kobo,wallet_type").eq("reference", `refund:${attempt.reference}`).maybeSingle();
        const verified = !refundError && !posted?.error && posted?.data?.user_id === attempt.user_id &&
          posted?.data?.category === "refund" && posted?.data?.wallet_type === refundWalletType && Number(posted?.data?.amount_kobo) === amountKobo;
        if (!verified) {
          await supabaseAdmin.from("vtu_purchase_attempts").update({
            status: "refund_failed",
            provider_message: "Bigisub signed failure settlement received, but customer refund verification failed.",
            updated_at: now,
          }).eq("reference", attempt.reference);
          return new Response("Customer refund could not be verified; retry", { status: 503 });
        }
        const { error: updateError } = await supabaseAdmin.from("vtu_purchase_attempts").update({
          status: "refunded",
          provider_message: "Bigisub signed settlement webhook confirmed failure; customer wallet refund verified.",
          updated_at: now,
        }).eq("reference", attempt.reference);
        if (updateError) return new Response("Refund posted but transaction status update failed; retry", { status: 503 });
        return Response.json({ received: true, refunded: true });
      },
    },
  },
});
