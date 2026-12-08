import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getDataDropFundingQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: quote, error } = await (context.supabase as any).rpc("data_drop_funding_quote", { _campaign_id: data.campaignId });
    if (error) throw new Error(error.message || "Could not calculate Data Drop funding.");
    return quote as {
      campaign_id: string; network: string; per_claim_mb: number; max_claims: number;
      unit_price_kobo: number; total_charge_kobo: number; plan_name: string; message: string;
    };
  });

export const fundDataDrop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc("data_drop_fund_campaign", {
      _campaign_id: data.campaignId,
      _creator_id: context.userId,
    });
    if (error) throw new Error(error.message || "Data Drop funding failed.");
    return result as {
      success: boolean; already_funded: boolean; reference: string;
      total_charge_kobo: number; unit_price_kobo?: number; status: string; message: string; code: string;
    };
  });

/**
 * Activate only after checking the live Arewabundle wallet against the full
 * provider cost of every slot. The SQL RPC revalidates the exact mapped plan.
 */
export const activateDataDrop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (process.env["AREWABUNDLE_DATA_DROP_DELIVERY_ENABLED"] !== "true") {
      throw new Error("Data Drop delivery is safety-gated until the Arewabundle response and callback flow pass a controlled test.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: campaign, error: campaignError } = await (supabaseAdmin as any)
      .from("data_drop_campaigns")
      .select("id,creator_id,status,product_id,max_claims")
      .eq("id", data.campaignId)
      .eq("creator_id", context.userId)
      .maybeSingle();
    if (campaignError || !campaign) throw new Error("Could not find your Data Drop.");
    if (campaign.status === "active") return { success: true, status: "active", already_active: true };
    if (campaign.status !== "funded" || !campaign.product_id) {
      throw new Error("Fund your Data Drop before activating it.");
    }

    const { data: product, error: productError } = await (supabaseAdmin as any)
      .from("vtu_products")
      .select("cost_kobo")
      .eq("id", campaign.product_id)
      .maybeSingle();
    if (productError || !product || !Number(product.cost_kobo)) {
      throw new Error("The mapped Arewabundle plan has no verified provider cost. Ask the admin to check its mapping.");
    }

    const { authenticateArewabundle } = await import("./arewabundle-account.server");
    const account = await authenticateArewabundle();
    if (account.balanceNaira === null) {
      throw new Error("Arewabundle did not provide a readable wallet balance. The Data Drop has not been activated.");
    }
    const providerBalanceKobo = Math.floor(account.balanceNaira * 100);
    const requiredKobo = Number(product.cost_kobo) * Number(campaign.max_claims);
    if (!Number.isSafeInteger(requiredKobo) || providerBalanceKobo < requiredKobo) {
      throw new Error("Arewabundle wallet balance is insufficient for all recipient deliveries. Top up the provider account before activating.");
    }

    const { data: result, error } = await (supabaseAdmin as any).rpc("data_drop_activate_campaign", {
      _campaign_id: data.campaignId,
      _creator_id: context.userId,
      _provider_balance_kobo: providerBalanceKobo,
    });
    if (error) throw new Error(error.message || "Could not activate this Data Drop.");
    return result as { success: boolean; status: string; expires_at: string; already_active: boolean };
  });

/**
 * Confirms the recipient's reserved slot, then sends exactly one provider
 * request. Data Drop delivery is prepaid by the creator: never debit the
 * recipient or charge the creator a second time.
 */
export const claimAndDeliverDataDrop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    reservationId: z.string().uuid(),
    reservationToken: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: before, error: beforeError } = await (supabaseAdmin as any)
      .from("data_drop_reservations")
      .select("id,campaign_id,user_id,phone,status,reservation_token")
      .eq("id", data.reservationId).maybeSingle();
    if (beforeError || !before || before.user_id && before.user_id !== context.userId ||
        before.reservation_token !== data.reservationToken) throw new Error("This reservation could not be verified.");
    if (before.status === "reserved") {
      const { error } = await (context.supabase as any).rpc("data_drop_confirm_reservation", {
        _reservation_id: data.reservationId, _token: data.reservationToken,
      });
      if (error) throw new Error(error.message || "Could not confirm your reserved slot.");
    } else if (before.status !== "claimed" || before.user_id !== context.userId) {
      throw new Error("This reservation is no longer available to your account.");
    }

    const { data: reservation, error: reservationError } = await (supabaseAdmin as any)
      .from("data_drop_reservations").select("id,campaign_id,user_id,phone,status")
      .eq("id", data.reservationId).maybeSingle();
    if (reservationError || !reservation || reservation.user_id !== context.userId ||
        reservation.status !== "claimed" || !reservation.phone) {
      throw new Error("Your reservation could not be confirmed. Contact support before trying another claim.");
    }

    const { data: campaign, error: campaignError } = await (supabaseAdmin as any)
      .from("data_drop_campaigns")
      .select("id,creator_id,network,per_claim_mb,status,expires_at,product_id,unit_price_kobo")
      .eq("id", reservation.campaign_id).maybeSingle();
    if (campaignError || !campaign || campaign.status !== "active" ||
        !campaign.expires_at || new Date(campaign.expires_at).getTime() <= Date.now() ||
        !campaign.product_id || !Number(campaign.unit_price_kobo)) {
      throw new Error("This Data Drop is not currently deliverable. Contact the creator or support.");
    }

    const { data: product, error: productError } = await (supabaseAdmin as any)
      .from("vtu_products")
      .select("id,network_id,network_name,data_plan_id,data_size_mb,cost_kobo,selling_price_kobo,plan_name,provider_id,vtu_providers!inner(adapter,enabled,data_enabled,api_token_encrypted,transaction_pin_encrypted)")
      .eq("id", campaign.product_id).eq("active", true).eq("archived", false).maybeSingle();
    const provider = product?.vtu_providers as {
      adapter: string; enabled: boolean; data_enabled: boolean;
      api_token_encrypted: string | null; transaction_pin_encrypted: string | null;
    } | null;
    if (productError || !product || !provider || !["arewabundle","bigisub"].includes(provider.adapter) ||
        !provider.enabled || !provider.data_enabled || !product.data_plan_id ||
        Number(product.data_size_mb) !== Number(campaign.per_claim_mb) ||
        product.network_name.toLowerCase() !== campaign.network.toLowerCase() ||
        Number(product.selling_price_kobo) !== Number(campaign.unit_price_kobo)) {
      throw new Error("The exact provider plan configured for this Data Drop is no longer available. No replacement plan was sent.");
    }

    const reference = `DROP-${reservation.id}`;
    const { data: prior, error: priorError } = await (supabaseAdmin as any)
      .from("vtu_purchase_attempts").select("reference,status,provider_message")
      .eq("data_drop_reservation_id", reservation.id).maybeSingle();
    if (priorError) throw new Error("Could not check the existing delivery attempt. Do not retry.");
    if (prior) {
      if (prior.status === "successful") return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Your data delivery was already confirmed.", reference: prior.reference };
      return { success: false, status: prior.status === "refunded" ? "refunded" : "pending", claim_mb: campaign.per_claim_mb, network: campaign.network,
        message: prior.status === "refunded" ? "Delivery failed. The creator's wallet was refunded for this slot." : "Your delivery is already processing or needs review. Do not submit another claim.", reference: prior.reference };
    }

    const { error: insertError } = await (supabaseAdmin as any).from("vtu_purchase_attempts").insert({
      reference, request_id: crypto.randomUUID(), user_id: campaign.creator_id, recipient_user_id: context.userId,
      service: "data", provider: provider.adapter, product_id: product.id, network_name: campaign.network,
      phone: reservation.phone, amount_kobo: Number(campaign.unit_price_kobo), status: "pending",
      provider_message: "Prepaid Data Drop delivery initialized.", data_drop_campaign_id: campaign.id,
      data_drop_reservation_id: reservation.id,
    });
    if (insertError) {
      const { data: raced } = await (supabaseAdmin as any).from("vtu_purchase_attempts")
        .select("reference,status").eq("data_drop_reservation_id", reservation.id).maybeSingle();
      if (raced) return { success: raced.status === "successful", status: raced.status === "successful" ? "delivered" : raced.status === "refunded" ? "refunded" : "pending",
        claim_mb: campaign.per_claim_mb, network: campaign.network, message: "This delivery request is already recorded.", reference: raced.reference };
      throw new Error("Could not safely initialize delivery. Contact support; do not reserve another slot.");
    }

    const markSuccessful = async (message: string, providerReference?: string | null) => {
      const { data: updated, error } = await (supabaseAdmin as any).from("vtu_purchase_attempts")
        .update({ status: "successful", provider_reference: providerReference ?? reference,
          provider_message: message.slice(0,500), updated_at: new Date().toISOString() })
        .eq("reference", reference).in("status", ["pending","uncertain"]).select("reference").maybeSingle();
      if (error || !updated) throw new Error("Provider success could not be saved. Contact support with reference " + reference);
    };
    const refundFailedSlot = async (message: string) => {
      const { data: result, error } = await (supabaseAdmin as any).rpc("data_drop_refund_failed_slot", {
        _request_id: reference, _response: message.slice(0,500),
      });
      if (error || !(result as {success?:boolean})?.success) throw new Error("Provider failure was received but the creator's slot refund could not be verified. Contact support with reference " + reference);
    };
    let requestSent = false;
    try {
      if (provider.adapter === "bigisub") {
        const rawKey = process.env["VTU_CREDENTIALS_ENCRYPTION_KEY"];
        if (!rawKey || !/^[a-fA-F0-9]{64}$/.test(rawKey)) throw new Error("Bigisub credential encryption is not configured.");
        const decrypt = (value: string | null) => {
          if (!value) throw new Error("Bigisub API token or transaction PIN is missing.");
          const [ivHex, tagHex, encryptedHex] = value.split(":");
          if (!ivHex || !tagHex || !encryptedHex) throw new Error("Stored Bigisub credential format is invalid.");
          const { createDecipheriv } = await import("node:crypto");
          const decipher = createDecipheriv("aes-256-gcm", Buffer.from(rawKey,"hex"), Buffer.from(ivHex,"hex"));
          decipher.setAuthTag(Buffer.from(tagHex,"hex"));
          return Buffer.concat([decipher.update(Buffer.from(encryptedHex,"hex")),decipher.final()]).toString("utf8");
        };
        const token = decrypt(provider.api_token_encrypted);
        const pin = decrypt(provider.transaction_pin_encrypted);
        if (!/^\d{4}$/.test(pin)) throw new Error("Bigisub transaction PIN is invalid.");
        const networkIds: Record<string,number> = { MTN:1, GLO:2, AIRTEL:3, "9MOBILE":4 };
        const network = networkIds[campaign.network.trim().toUpperCase()];
        const plan = Number(product.data_plan_id);
        if (!network || Number(product.network_id) !== network || !Number.isInteger(plan) || plan <= 0) throw new Error("Bigisub network or plan mapping is invalid.");
        requestSent = true;
        const response = await fetch("https://api.bigisub.ng/api/v2/vtu/data/purchase/", {
          method:"POST", redirect:"manual", signal:AbortSignal.timeout(25000),
          headers:{ Authorization:`Token ${token}`, "Content-Type":"application/json", Accept:"application/json" },
          body:JSON.stringify({ network, plan, phone_number:reservation.phone, pin, ported_number:false }),
        });
        const body = await response.json().catch(()=>null) as {success?:boolean;data?:{transaction_id?:string;reference?:string;status?:string;message?:string};message?:string}|null;
        const status = String(body?.data?.status ?? "").toLowerCase();
        const message = body?.message ?? body?.data?.message ?? `Bigisub HTTP ${response.status}`;
        if (response.ok && body?.success === true && status === "successful") {
          await markSuccessful(message, body?.data?.transaction_id ?? body?.data?.reference);
          return {success:true,status:"delivered",claim_mb:campaign.per_claim_mb,network:campaign.network,message:`Delivered ${campaign.per_claim_mb}MB to your phone.`,reference};
        }
        if (status === "failed" || (!response.ok && response.status >= 400 && response.status < 500)) {
          await refundFailedSlot(message);
          return {success:false,status:"refunded",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"Provider confirmed failure. The creator's wallet was refunded for this slot.",reference};
        }
        await (supabaseAdmin as any).from("vtu_purchase_attempts").update({status:"uncertain",provider_message:message.slice(0,500),updated_at:new Date().toISOString()}).eq("reference",reference);
        return {success:false,status:"pending",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"Bigisub has not confirmed a final result. Please do not retry.",reference};
      }

      const { authenticateArewabundle } = await import("./arewabundle-account.server");
      const account = await authenticateArewabundle();
      requestSent = true;
      const response = await fetch("https://api.arewabundle.com.ng/api/data", {
        method:"POST", redirect:"manual", signal:AbortSignal.timeout(25000),
        headers:{Authorization:`Token ${account.accessToken}`,"Content-Type":"application/json",Accept:"application/json"},
        body:JSON.stringify({network:product.network_id,phone:reservation.phone,data_plan:product.data_plan_id,bypass:false,"request-id":reference}),
      });
      const body = await response.json().catch(()=>null) as {status?:string;message?:string;response?:string}|null;
      const message = body?.message ?? body?.response ?? `Arewabundle HTTP ${response.status}`;
      if (response.ok && body?.status === "success") {
        const {data:settled,error:settleError}=await (supabaseAdmin as any).rpc("arewabundle_apply_webhook",{_request_id:reference,_status:"success",_response:message.slice(0,500)});
        if(settleError || !(settled as {matched?:boolean})?.matched) throw new Error("Arewabundle success could not be reconciled. Contact support with reference "+reference);
        return {success:true,status:"delivered",claim_mb:campaign.per_claim_mb,network:campaign.network,message:`Delivered ${campaign.per_claim_mb}MB to your phone.`,reference};
      }
      if (body?.status === "fail") {
        await refundFailedSlot(message);
        return {success:false,status:"refunded",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"Arewabundle confirmed failure. The creator's wallet was refunded for this slot.",reference};
      }
      await (supabaseAdmin as any).from("vtu_purchase_attempts").update({status:"uncertain",provider_message:message.slice(0,500),updated_at:new Date().toISOString()}).eq("reference",reference);
      return {success:false,status:"pending",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"Arewabundle has not confirmed a final result. Please do not retry.",reference};
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0,400) : "Provider request failed.";
      if (!requestSent) {
        try {
          await refundFailedSlot("Provider request was not sent: "+message);
          return {success:false,status:"refunded",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"Provider connection failed before delivery. The creator's slot cost was refunded.",reference};
        } catch {
          await (supabaseAdmin as any).from("vtu_purchase_attempts").update({status:"uncertain",provider_message:message,updated_at:new Date().toISOString()}).eq("reference",reference);
        }
      } else {
        await (supabaseAdmin as any).from("vtu_purchase_attempts").update({status:"uncertain",provider_message:message,updated_at:new Date().toISOString()}).eq("reference",reference);
      }
      return {success:false,status:"pending",claim_mb:campaign.per_claim_mb,network:campaign.network,message:"The provider result is not confirmed. Do not retry; contact support with reference "+reference,reference};
    }
  });


/** Read only the signed-in recipient's delivery result so async webhooks appear on the claim page. */
export const getDataDropDeliveryStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reservationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: reservation, error: reservationError } = await (supabaseAdmin as any)
      .from("data_drop_reservations")
      .select("id,user_id,campaign_id")
      .eq("id", data.reservationId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (reservationError || !reservation) throw new Error("Delivery status is not available for this account.");

    const { data: attempt, error: attemptError } = await (supabaseAdmin as any)
      .from("vtu_purchase_attempts")
      .select("reference,status,provider_message")
      .eq("data_drop_reservation_id", reservation.id)
      .maybeSingle();
    if (attemptError) throw new Error("Could not check the latest delivery status.");
    const status = attempt?.status === "successful" ? "delivered"
      : attempt?.status === "delivery_failed" ? "failed"
      : attempt?.status === "refunded" ? "refunded"
      : "pending";
    return {
      success: status === "delivered",
      status,
      reference: attempt?.reference ?? undefined,
      message: status === "delivered" ? "Arewabundle confirmed your data delivery."
        : status === "failed" ? "The provider confirmed failure. The prepaid slot has returned to the giveaway."
        : status === "refunded" ? "The transaction was refunded. Contact support if you need help."
        : "Arewabundle has not provided a final result yet. This page will check again automatically.",
    };
  });
