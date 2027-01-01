import { createServerFn } from "@tanstack/react-start";
import { createDecipheriv } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type CampaignPurchaseResult = {
  success: boolean;
  status: "delivered" | "pending" | "refunded";
  message: string;
  reference?: string;
  amount_kobo?: number;
  network?: string;
  plan_size_mb?: number;
};

function normalizeNigerianPhone(value: string): string {
  let phone = value.replace(/\D/g, "");
  if (phone.startsWith("234") && phone.length === 13) phone = "0" + phone.slice(3);
  if (phone.length === 10) phone = "0" + phone;
  if (!/^0[789][01]\d{8}$/.test(phone)) throw new Error("Enter a valid Nigerian phone number.");
  return phone;
}

function decryptProviderSecret(value: string | null | undefined): string {
  if (!value) throw new Error("Provider credentials are not configured.");
  const rawKey = process.env["VTU_CREDENTIALS_ENCRYPTION_KEY"];
  if (!rawKey || !/^[a-fA-F0-9]{64}$/.test(rawKey)) {
    throw new Error("Provider credential encryption is not configured.");
  }
  const [ivHex, tagHex, encryptedHex] = value.split(":");
  if (!ivHex || !tagHex || !encryptedHex) throw new Error("Stored provider credential format is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(rawKey, "hex"), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

async function requireAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || !data) throw new Error("Administrator permission required.");
}

export const getActiveCampaign = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any)
      .from("data_campaigns")
      .select("id,is_active,network_name,plan_name,plan_size_mb,provider_id,promo_price_kobo,normal_price_kobo,total_slots,claimed_slots,starts_at,ends_at")
      .eq("is_active", true)
      .gt("ends_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error("Could not load the active data campaign.");
    const campaigns = (data ?? []).filter((campaign: any) =>
      Number(campaign.claimed_slots) < Number(campaign.total_slots)
    );
    if (!campaigns.length) return [];
    const { data: plans, error: plansError } = await (context.supabase as any)
      .from("data_campaign_plans")
      .select("id,campaign_id,product_id,plan_name,plan_size_mb,promo_price_kobo,normal_price_kobo,sort_order")
      .in("campaign_id", campaigns.map((campaign: any) => campaign.id))
      .order("sort_order");
    if (plansError) throw new Error("Could not load campaign plans.");
    return campaigns.map((campaign: any) => ({
      ...campaign,
      plans: (plans ?? []).filter((plan: any) => plan.campaign_id === campaign.id),
    }));
  });

export const getAdminCampaignData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [campaigns, providers, products, purchases, plans] = await Promise.all([
      (supabaseAdmin as any).from("data_campaigns").select("*").order("created_at", { ascending: false }).limit(30),
      (supabaseAdmin as any).from("vtu_providers")
        .select("id,name,adapter,enabled,data_enabled,connection_status,api_token_encrypted,transaction_pin_encrypted")
        .order("name"),
      (supabaseAdmin as any).from("vtu_products")
        .select("id,provider_id,service,network_name,network_id,plan_name,data_plan_id,data_size_mb,selling_price_kobo,active,archived")
        .eq("service", "data").eq("archived", false).order("network_name").order("plan_name"),
      (supabaseAdmin as any).from("data_campaign_purchases")
        .select("id,campaign_id,created_at,phone,network_name,amount_kobo,status,provider_reference,provider_message")
        .order("created_at", { ascending: false }).limit(100),
      (supabaseAdmin as any).from("data_campaign_plans").select("*").order("sort_order"),
    ]);
    if (campaigns.error || providers.error || products.error || purchases.error || plans.error) {
      throw new Error("Could not load campaign administration data. Confirm the multi-plan campaign migration has been applied.");
    }
    return {
      campaigns: (campaigns.data ?? []).map((campaign: any) => ({
        ...campaign,
        plans: (plans.data ?? []).filter((plan: any) => plan.campaign_id === campaign.id),
      })),
      providers: (providers.data ?? []).map(({ api_token_encrypted, transaction_pin_encrypted, ...provider }: { api_token_encrypted?: string | null; transaction_pin_encrypted?: string | null; [key: string]: unknown }) => ({
        ...provider,
        has_api_token: Boolean(api_token_encrypted),
        has_transaction_pin: Boolean(transaction_pin_encrypted),
      })),
      products: products.data ?? [],
      purchases: purchases.data ?? [],
    };
  });

const campaignSaveSchema = z.object({
  id: z.string().uuid().optional(),
  isActive: z.boolean(),
  networkName: z.string().trim().min(2).max(40),
  providerId: z.string().uuid(),
  plans: z.array(z.object({
    productId: z.string().uuid(),
    promoPriceKobo: z.number().int().positive().max(10_000_000),
    normalPriceKobo: z.number().int().positive().max(10_000_000),
  }).refine((plan) => plan.normalPriceKobo >= plan.promoPriceKobo, {
    message: "Normal price must be at least the campaign price.",
    path: ["normalPriceKobo"],
  })).min(1).max(3),
  totalSlots: z.number().int().min(1).max(100_000),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});

export const saveAdminCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => campaignSaveSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (new Date(data.endsAt).getTime() <= new Date(data.startsAt).getTime()) {
      throw new Error("Sale end time must be later than its start time.");
    }
    if (data.isActive && new Date(data.endsAt).getTime() <= Date.now()) {
      throw new Error("An active campaign must have an end time in the future.");
    }
    if (new Set(data.plans.map((plan) => plan.productId)).size !== data.plans.length) {
      throw new Error("A provider data plan can only be added once to a campaign.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: provider, error: providerError } = await (supabaseAdmin as any).from("vtu_providers")
      .select("id,adapter,enabled,data_enabled,connection_status")
      .eq("id", data.providerId).maybeSingle();
    if (providerError || !provider || !provider.enabled || !provider.data_enabled ||
        !["arewabundle", "bigisub"].includes(provider.adapter) ||
        (provider.adapter === "bigisub" && provider.connection_status !== "authenticated")) {
      throw new Error("Choose an enabled Arewabundle or Bigisub provider with data purchases enabled.");
    }
    const { data: products, error: productError } = await (supabaseAdmin as any).from("vtu_products")
      .select("id,provider_id,service,network_name,active,archived,data_plan_id,data_size_mb")
      .in("id", data.plans.map((plan) => plan.productId));
    if (productError || products?.length !== data.plans.length ||
        products.some((product: any) => product.provider_id !== data.providerId ||
          product.service !== "data" || !product.active || product.archived ||
          !product.data_plan_id || !product.data_size_mb ||
          product.network_name.trim().toLowerCase() !== data.networkName.trim().toLowerCase())) {
      throw new Error("All selected plans must be active data plans on the same provider and network.");
    }

    const { data: saved, error } = await (supabaseAdmin as any).rpc("admin_save_data_campaign", {
      _campaign_id: data.id ?? null,
      _is_active: data.isActive,
      _network_name: data.networkName,
      _provider_id: data.providerId,
      _total_slots: data.totalSlots,
      _starts_at: data.startsAt,
      _ends_at: data.endsAt,
      _plans: data.plans,
    });
    if (error || !saved) {
      throw new Error(error?.message || "Could not save the data campaign.");
    }
    return saved;
  });

export const deleteAdminCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: campaign, error: campaignError } = await (supabaseAdmin as any)
      .from("data_campaigns").select("id,is_active,ends_at").eq("id", data.campaignId).maybeSingle();
    if (campaignError || !campaign) throw new Error("Campaign not found.");
    // The database function detaches historical purchase rows and deletes the
    // campaign in one transaction. Purchase, wallet and provider snapshots remain.
    const { data: result, error } = await (supabaseAdmin as any).rpc(
      "delete_data_campaign_preserve_history",
      { _campaign_id: data.campaignId },
    );
    if (error || result?.success !== true) {
      throw new Error(error?.message || result?.message || "Could not delete this campaign.");
    }
    return { success: true, preservedPurchases: Number(result.preserved_purchases ?? 0) };
  });

export const purchaseCampaignData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    campaignId: z.string().uuid(),
    campaignPlanId: z.string().uuid(),
    phone: z.string().min(10).max(20),
    requestId: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }): Promise<CampaignPurchaseResult> => {
    const phone = normalizeNigerianPhone(data.phone);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: initialized, error: initError } = await (context.supabase as any).rpc("data_campaign_init_plan_purchase", {
      _campaign_id: data.campaignId,
      _campaign_plan_id: data.campaignPlanId,
      _phone: phone,
      _request_id: data.requestId,
    });
    if (initError || !initialized || initialized.success !== true) {
      throw new Error(initError?.message || "Could not reserve this campaign purchase.");
    }

    const purchaseId = String(initialized.purchase_id ?? "");
    const reference = String(initialized.reference ?? "");
    const network = String(initialized.network ?? "");
    const planSizeMb = Number(initialized.plan_size_mb);
    if (!purchaseId || !reference) throw new Error("The campaign purchase was reserved but its reference could not be loaded.");

    // A retry with the same request ID must never dispatch a second provider request.
    if (initialized.already_initialized) {
      const { data: prior, error: priorError } = await (supabaseAdmin as any).from("data_campaign_purchases")
        .select("status,provider_reference,provider_message")
        .eq("id", purchaseId).eq("user_id", context.userId).maybeSingle();
      if (priorError || !prior) throw new Error("This purchase is already recorded. Contact support before retrying.");
      if (prior.status === "successful") {
        return { success: true, status: "delivered", message: "Your data delivery was already confirmed.", reference, network, plan_size_mb: planSizeMb };
      }
      if (prior.status === "refunded") {
        return { success: false, status: "refunded", message: "This purchase was refunded to your wallet.", reference, network, plan_size_mb: planSizeMb };
      }
      return { success: false, status: "pending", message: "This purchase is already processing. Please do not submit it again.", reference, network, plan_size_mb: planSizeMb };
    }

    const { data: provider, error: providerError } = await (supabaseAdmin as any).from("vtu_providers")
      .select("id,adapter,enabled,data_enabled,connection_status,api_token_encrypted,transaction_pin_encrypted")
      .eq("id", initialized.provider_id).maybeSingle();
    const providerAdapter = String(initialized.provider_adapter ?? "");
    const networkIdSnapshot = Number(initialized.network_id);
    const planIdSnapshot = Number(initialized.data_plan_id);


    const setUncertain = async (message: string, providerReference?: string | null) => {
      const { error } = await (supabaseAdmin as any).from("data_campaign_purchases").update({
        status: "uncertain",
        provider_reference: providerReference ?? null,
        provider_message: message.slice(0, 500),
        updated_at: new Date().toISOString(),
      }).eq("id", purchaseId).in("status", ["pending", "uncertain"]);
      if (error) throw new Error("Provider outcome is uncertain and could not be saved. Contact support with reference " + reference);
    };
    const finalizeSuccess = async (message: string, providerReference?: string | null) => {
      const { data: settled, error } = await (supabaseAdmin as any).rpc("data_campaign_finalize_success", {
        _purchase_id: purchaseId,
        _provider_txn: providerReference ?? reference,
        _message: message.slice(0, 500),
      });
      if (error || settled?.success !== true) {
        await setUncertain("Provider confirmed success, but campaign settlement needs review. " + message, providerReference);
        return false;
      }
      return true;
    };
    const refund = async (message: string) => {
      const { data: result, error } = await (supabaseAdmin as any).rpc("data_campaign_refund_purchase", {
        _purchase_id: purchaseId,
        _message: message.slice(0, 500),
      });
      if (error || result?.success !== true) {
        await setUncertain("Provider failure received, but wallet refund could not be verified. " + message);
        return false;
      }
      return true;
    };

    if (providerError || !provider || !provider.enabled || !provider.data_enabled ||
        provider.adapter !== providerAdapter ||
        (provider.adapter === "bigisub" && provider.connection_status !== "authenticated") ||
        !Number.isInteger(networkIdSnapshot) || networkIdSnapshot <= 0 ||
        !Number.isInteger(planIdSnapshot) || planIdSnapshot <= 0) {
      const refunded = await refund("Campaign provider or exact plan mapping is no longer available; no provider request was sent.");
      return {
        success: false, status: refunded ? "refunded" : "pending",
        message: refunded ? "The plan is unavailable. Your wallet has been refunded." : "The plan is unavailable and the refund needs review.",
        reference, network, plan_size_mb: planSizeMb,
      };
    }

    let requestSent = false;
    try {
      let response: Response;
      let body: any;
      if (provider.adapter === "bigisub") {
        const token = decryptProviderSecret(provider.api_token_encrypted);
        const pin = decryptProviderSecret(provider.transaction_pin_encrypted);
        if (!/^\d{4}$/.test(pin)) throw new Error("Bigisub transaction PIN is invalid.");
        const networkIds: Record<string, number> = { MTN: 1, GLO: 2, AIRTEL: 3, "9MOBILE": 4 };
        const networkId = networkIds[network.trim().toUpperCase()];
        const plan = planIdSnapshot;
        if (!networkId || networkIdSnapshot !== networkId || !Number.isInteger(plan) || plan <= 0) {
          throw new Error("Bigisub network or plan mapping is invalid.");
        }
        requestSent = true;
        response = await fetch("https://api.bigisub.ng/api/v2/vtu/data/purchase/", {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(25000),
          headers: { Authorization: `Token ${token}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ network: networkId, plan, phone_number: phone, pin, ported_number: false }),
        });
        body = await response.json().catch(() => null);
        const providerStatus = String(body?.data?.status ?? "").toLowerCase();
        const message = String(body?.message ?? body?.data?.message ?? `Bigisub HTTP ${response.status}`);
        const providerReference = body?.data?.transaction_id ?? body?.data?.reference ?? null;
        if (response.ok && body?.success === true && providerStatus === "successful") {
          const settled = await finalizeSuccess(message, providerReference);
          return { success: settled, status: settled ? "delivered" : "pending",
            message: settled ? `Delivered ${planSizeMb}MB to your phone.` : "Provider confirmed delivery; final recording is being reviewed.",
            reference, network, plan_size_mb: planSizeMb };
        }
        if (providerStatus === "failed") {
          // Persist the provider reference before refunding so a signed webhook
          // can still reconcile this transaction if the refund call is interrupted.
          await setUncertain(message, providerReference);
          const refunded = await refund(message);
          return { success: false, status: refunded ? "refunded" : "pending",
            message: refunded ? "Bigisub confirmed failure. Your wallet has been refunded." : "The provider confirmed failure, but the refund needs review.",
            reference, network, plan_size_mb: planSizeMb };
        }
        await setUncertain(message, providerReference);
        return { success: false, status: "pending", message: "Bigisub has not confirmed a final result. Please do not retry.", reference, network, plan_size_mb: planSizeMb };
      }

      if (provider.adapter !== "arewabundle") throw new Error("This campaign provider adapter is not supported.");
      const { authenticateArewabundle } = await import("./arewabundle-account.server");
      const account = await authenticateArewabundle();
      requestSent = true;
      response = await fetch("https://api.arewabundle.com.ng/api/data", {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(25000),
        headers: { Authorization: `Token ${account.accessToken}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          network: networkIdSnapshot, phone, data_plan: planIdSnapshot,
          bypass: false, "request-id": reference,
        }),
      });
      body = await response.json().catch(() => null);
      const message = String(body?.message ?? body?.response ?? `Arewabundle HTTP ${response.status}`);
      if (response.ok && body?.status === "success") {
        const settled = await finalizeSuccess(message, reference);
        return { success: settled, status: settled ? "delivered" : "pending",
          message: settled ? `Delivered ${planSizeMb}MB to your phone.` : "Provider confirmed delivery; final recording is being reviewed.",
          reference, network, plan_size_mb: planSizeMb };
      }
      if (body?.status === "fail") {
        const refunded = await refund(message);
        return { success: false, status: refunded ? "refunded" : "pending",
          message: refunded ? "Arewabundle confirmed failure. Your wallet has been refunded." : "The provider confirmed failure, but the refund needs review.",
          reference, network, plan_size_mb: planSizeMb };
      }
      await setUncertain(message, reference);
      return { success: false, status: "pending", message: "Arewabundle has not confirmed a final result. Please do not retry.", reference, network, plan_size_mb: planSizeMb };
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 400) : "Provider request failed.";
      if (!requestSent) {
        const refunded = await refund("Provider request was not sent: " + message);
        return {
          success: false, status: refunded ? "refunded" : "pending",
          message: refunded ? "The provider connection failed before delivery. Your wallet has been refunded." : "The request was not sent, but the refund needs review.",
          reference, network, plan_size_mb: planSizeMb,
        };
      }
      await setUncertain(message);
      return {
        success: false, status: "pending",
        message: "The provider result is not confirmed. Do not retry; contact support with reference " + reference,
        reference, network, plan_size_mb: planSizeMb,
      };
    }
  });
