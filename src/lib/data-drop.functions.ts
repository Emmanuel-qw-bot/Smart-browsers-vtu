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
    // Never debit a creator for a campaign while recipient delivery is disabled
    // or asynchronous provider reconciliation is not configured.
    if (process.env["AREWABUNDLE_DATA_DROP_DELIVERY_ENABLED"] !== "true") {
      throw new Error("Data Drop delivery is not enabled yet. Your wallet has not been charged.");
    }
    const webhookSecret = process.env["AREWABUNDLE_WEBHOOK_SECRET"];
    if (!webhookSecret || webhookSecret.length < 32) {
      throw new Error("Arewabundle webhook reconciliation is not configured. Your wallet has not been charged.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Preflight provider capacity BEFORE the creator's wallet is debited.
    const { data: campaign, error: campaignError } = await (supabaseAdmin as any)
      .from("data_drop_campaigns")
      .select("id,creator_id,status,product_id,max_claims")
      .eq("id", data.campaignId)
      .eq("creator_id", context.userId)
      .maybeSingle();
    if (campaignError || !campaign) throw new Error("Could not verify this Data Drop. Your wallet has not been charged.");
    if (campaign.status === "funded" || campaign.status === "active") {
      return { success: true, already_funded: true, status: campaign.status, message: "This Data Drop is already funded. Checking its activation status." };
    }
    if (campaign.status !== "draft" || !campaign.product_id) {
      throw new Error("This Data Drop is not ready for funding. Your wallet has not been charged.");
    }
    const { data: product, error: productError } = await (supabaseAdmin as any)
      .from("vtu_products")
      .select("cost_kobo,active,archived,provider_id,vtu_providers!inner(adapter,enabled,data_enabled)")
      .eq("id", campaign.product_id)
      .maybeSingle();
    const provider = product?.vtu_providers as { adapter: string; enabled: boolean; data_enabled: boolean } | null;
    if (productError || !product || !provider || provider.adapter !== "arewabundle" ||
        !provider.enabled || !provider.data_enabled || !product.active || product.archived ||
        !Number.isSafeInteger(Number(product.cost_kobo)) || Number(product.cost_kobo) <= 0) {
      throw new Error("The exact Arewabundle plan is not active or has no verified provider cost. Your wallet has not been charged.");
    }
    const { authenticateArewabundle } = await import("./arewabundle-account.server");
    const account = await authenticateArewabundle();
    const requiredKobo = Number(product.cost_kobo) * Number(campaign.max_claims);
    if (account.balanceNaira === null || !Number.isSafeInteger(requiredKobo) ||
        Math.floor(account.balanceNaira * 100) < requiredKobo) {
      throw new Error("Arewabundle balance cannot cover every recipient delivery. Top up the provider wallet first. Your wallet has not been charged.");
    }
    const { data: result, error } = await (supabaseAdmin as any).rpc("data_drop_fund_campaign", {
      _campaign_id: data.campaignId,
      _creator_id: context.userId,
    });
    if (error) throw new Error(error.message || "Data Drop funding failed.");
    return result as {
      success: boolean; already_funded: boolean; reference: string;
      total_charge_kobo: number; unit_price_kobo?: number; status: string; message: string;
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
    if (process.env["AREWABUNDLE_DATA_DROP_DELIVERY_ENABLED"] !== "true") {
      throw new Error("Data Drop delivery is temporarily safety-gated while provider settlement is being verified. Your reservation will expire normally; no wallet has been charged again.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: beforeConfirm, error: beforeError } = await (supabaseAdmin as any)
      .from("data_drop_reservations")
      .select("id,campaign_id,user_id,phone,status,reservation_token")
      .eq("id", data.reservationId)
      .maybeSingle();
    if (beforeError || !beforeConfirm || beforeConfirm.reservation_token !== data.reservationToken) {
      throw new Error("This reservation could not be verified.");
    }
    if (beforeConfirm.status === "reserved") {
      const { error: confirmError } = await (context.supabase as any).rpc(
        "data_drop_confirm_reservation",
        { _reservation_id: data.reservationId, _token: data.reservationToken },
      );
      if (confirmError) throw new Error(confirmError.message || "Could not confirm your reserved slot.");
    } else if (beforeConfirm.status !== "claimed" || beforeConfirm.user_id !== context.userId) {
      throw new Error("This reservation is no longer available to your account.");
    }

    const { data: reservation, error: reservationError } = await (supabaseAdmin as any)
      .from("data_drop_reservations")
      .select("id,campaign_id,user_id,phone,status")
      .eq("id", data.reservationId)
      .maybeSingle();
    if (reservationError || !reservation || reservation.user_id !== context.userId ||
        reservation.status !== "claimed" || !reservation.phone) {
      throw new Error("Your reservation was confirmed, but its delivery record could not be verified. Contact support; do not reserve another slot.");
    }

    const { data: campaign, error: campaignError } = await (supabaseAdmin as any)
      .from("data_drop_campaigns")
      .select("id,creator_id,network,per_claim_mb,status,expires_at,product_id,unit_price_kobo")
      .eq("id", reservation.campaign_id)
      .maybeSingle();
    if (campaignError || !campaign || campaign.status !== "active" ||
        !campaign.expires_at || new Date(campaign.expires_at).getTime() <= Date.now() ||
        !campaign.product_id || !Number(campaign.unit_price_kobo)) {
      throw new Error("Your slot is recorded, but this Data Drop is not currently deliverable. Contact support with your reservation.");
    }

    const { data: product, error: productError } = await (supabaseAdmin as any)
      .from("vtu_products")
      .select("id,network_id,network_name,data_plan_id,data_size_mb,cost_kobo,selling_price_kobo,plan_name,provider_id,vtu_providers!inner(adapter,enabled,data_enabled)")
      .eq("id", campaign.product_id)
      .eq("active", true)
      .eq("archived", false)
      .maybeSingle();
    const provider = product?.vtu_providers as { adapter: string; enabled: boolean; data_enabled: boolean } | null;
    if (productError || !product || !provider || provider.adapter !== "arewabundle" ||
        !provider.enabled || !provider.data_enabled || !product.data_plan_id ||
        Number(product.data_size_mb) !== Number(campaign.per_claim_mb) ||
        product.network_name.toLowerCase() !== campaign.network.toLowerCase() ||
        Number(product.selling_price_kobo) !== Number(campaign.unit_price_kobo)) {
      throw new Error("The exact Arewabundle plan configured for this Data Drop is no longer available. Contact support; no replacement plan was sent.");
    }

    const reference = `DROP-${reservation.id}`;
    const { data: prior, error: priorError } = await (supabaseAdmin as any)
      .from("vtu_purchase_attempts")
      .select("reference,status,provider_message")
      .eq("data_drop_reservation_id", reservation.id)
      .maybeSingle();
    if (priorError) throw new Error("Could not check the existing delivery attempt. Do not retry.");
    if (prior) {
      if (prior.status === "successful") {
        return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Your data delivery was already confirmed." };
      }
      return {
        success: false,
        status: prior.status === "refunded" ? "failed" : "pending",
        claim_mb: campaign.per_claim_mb,
        network: campaign.network,
        message: prior.status === "refunded"
          ? "This delivery failed and the creator's slot cost was refunded. The slot is available again."
          : "Your delivery is already being processed or needs review. Please do not submit another claim.",
        reference: prior.reference,
      };
    }

    const requestId = crypto.randomUUID();
    const { error: insertError } = await (supabaseAdmin as any)
      .from("vtu_purchase_attempts")
      .insert({
        reference,
        request_id: requestId,
        // Keep the creator as the financial owner: the settlement RPC verifies
        // this against campaign.creator_id before it can return a failed slot.
        user_id: campaign.creator_id,
        recipient_user_id: context.userId,
        service: "data",
        provider: "arewabundle",
        product_id: product.id,
        network_name: campaign.network,
        phone: reservation.phone,
        amount_kobo: Number(campaign.unit_price_kobo),
        status: "pending",
        provider_message: "Prepaid Data Drop delivery initialized.",
        data_drop_campaign_id: campaign.id,
        data_drop_reservation_id: reservation.id,
      });
    if (insertError) {
      const { data: raced } = await (supabaseAdmin as any)
        .from("vtu_purchase_attempts")
        .select("reference,status")
        .eq("data_drop_reservation_id", reservation.id)
        .maybeSingle();
      if (raced) return {
        success: false, status: raced.status === "successful" ? "delivered" : "pending",
        claim_mb: campaign.per_claim_mb, network: campaign.network,
        message: "Your delivery request is already recorded. Please wait for its result.",
        reference: raced.reference,
      };
      throw new Error("Could not safely initialize delivery. Contact support; do not reserve another slot.");
    }

    const settle = async (status: "success" | "fail", response: string) => {
      const { data: settled, error } = await (supabaseAdmin as any).rpc("arewabundle_apply_webhook", {
        _request_id: reference,
        _status: status,
        _response: response.slice(0, 500),
      });
      if (error) throw new Error("The provider result could not be reconciled safely. Your delivery is held for review.");
      const { data: current } = await (supabaseAdmin as any)
        .from("vtu_purchase_attempts")
        .select("status")
        .eq("reference", reference)
        .maybeSingle();
      return { ...(settled as { status?: string; applied?: boolean }), status: current?.status ?? (settled as { status?: string })?.status };
    };

    let requestSent = false;
    try {
      const { authenticateArewabundle } = await import("./arewabundle-account.server");
      const account = await authenticateArewabundle();
      if (account.balanceNaira === null ||
          account.balanceNaira * 100 < Number(product.cost_kobo)) {
        const result = await settle("fail", "Arewabundle provider balance is insufficient for this recipient delivery.");
        if (result.status === "successful") return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Arewabundle confirmed this delivery." , reference };
        return { success: false, status: result.status === "delivery_failed" ? "failed" : result.status === "refunded" ? "refunded" : "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: result.status === "delivery_failed" ? "Delivery could not proceed because the provider balance is insufficient. The prepaid slot has been returned to the giveaway." : "The delivery outcome needs review; please do not retry.", reference };
      }

      requestSent = true;
      const response = await fetch("https://api.arewabundle.com.ng/api/data", {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(25000),
        headers: {
          Authorization: `Token ${account.accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          network: product.network_id,
          phone: reservation.phone,
          data_plan: product.data_plan_id,
          bypass: false,
          "request-id": reference,
        }),
      });
      const body = await response.json().catch(() => null) as { status?: string; message?: string; response?: string } | null;
      const providerMessage = body?.message ?? body?.response ?? `Arewabundle HTTP ${response.status}`;

      if (response.ok && body?.status === "success") {
        const result = await settle("success", providerMessage);
        if (result.status === "successful") return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: `Arewabundle confirmed delivery of ${campaign.per_claim_mb}MB to your number.`, reference };
        if (result.status === "delivery_failed") return { success: false, status: "failed", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "This delivery was already marked failed and its prepaid slot was returned to the giveaway.", reference };
        return { success: false, status: "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "The provider accepted the request, but final reconciliation is still pending.", reference };
      }
      if (body?.status === "fail") {
        const result = await settle("fail", providerMessage);
        if (result.status === "successful") return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Arewabundle's final reconciliation confirms delivery.", reference };
        if (result.status === "delivery_failed") return { success: false, status: "failed", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Arewabundle confirmed that delivery failed. The prepaid slot has been returned to the giveaway for another recipient.", reference };
        return { success: false, status: "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "The failure is awaiting safe reconciliation. Please do not retry.", reference };
      }

      await (supabaseAdmin as any).from("vtu_purchase_attempts")
        .update({ status: "uncertain", provider_message: providerMessage.slice(0, 500), updated_at: new Date().toISOString() })
        .eq("reference", reference).in("status", ["pending", "uncertain"]);
      return { success: false, status: "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Arewabundle has not provided a final result yet. Your claim is being checked; please do not retry.", reference };
    } catch (error) {
      const safeMessage = error instanceof Error ? error.message.slice(0, 300) : "Unknown provider error";
      if (!requestSent) {
        try {
          const result = await settle("fail", `Provider authentication failed before delivery request: ${safeMessage}`);
          if (result.status === "successful") return { success: true, status: "delivered", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Arewabundle confirmed delivery.", reference };
          return { success: false, status: result.status === "delivery_failed" ? "failed" : result.status === "refunded" ? "refunded" : "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: result.status === "delivery_failed" ? "Provider connection failed before delivery. The prepaid slot has been returned to the giveaway for another recipient." : "The delivery outcome needs review; please do not retry.", reference };
        } catch {
          await (supabaseAdmin as any).from("vtu_purchase_attempts")
            .update({ status: "uncertain", provider_message: "Provider authentication failed before sending data, but the failed-slot update requires review.", updated_at: new Date().toISOString() })
            .eq("reference", reference).in("status", ["pending", "uncertain"]);
          return { success: false, status: "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "Provider connection failed. The claim is held for administrator review; do not retry.", reference };
        }
      }
      await (supabaseAdmin as any).from("vtu_purchase_attempts")
        .update({ status: "uncertain", provider_message: safeMessage, updated_at: new Date().toISOString() })
        .eq("reference", reference).in("status", ["pending", "uncertain"]);
      return { success: false, status: "pending", claim_mb: campaign.per_claim_mb, network: campaign.network, message: "The provider response was interrupted. Delivery is under review; please do not retry.", reference };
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
