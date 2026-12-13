import { createServerFn } from "@tanstack/react-start";
import { createDecipheriv } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type WelcomeStatus = "successful" | "pending" | "uncertain" | "failed";

const BIGISUB_AIRTIME_NETWORK_IDS: Record<string, number> = {
  MTN: 1, GLO: 2, AIRTEL: 3, "9MOBILE": 4,
};

function normalizePhone(raw: string): string {
  let phone = raw.replace(/\D/g, "");
  if (phone.startsWith("234") && phone.length === 13) phone = "0" + phone.slice(3);
  if (phone.length === 10) phone = "0" + phone;
  if (!/^0[789][01]\d{8}$/.test(phone)) throw new Error("Enter a valid Nigerian phone number.");
  return phone;
}

function normalizeNetwork(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (cleaned === "9MOBILE" || cleaned === "9MOB" || cleaned === "ETISALAT") return "9mobile";
  if (cleaned === "GLO") return "Glo";
  if (cleaned === "AIRTEL") return "Airtel";
  if (cleaned === "MTN") return "MTN";
  throw new Error("Choose a supported network.");
}

function decryptProviderSecret(value: string | null | undefined): string | null {
  if (!value) return null;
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

export const getWelcomeAirtimeStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const [campaignResult, claimResult, identitiesResult, profileResult, adminResult] = await Promise.all([
      db.from("welcome_airtime_campaigns")
        .select("id,total_slots,claimed_slots,airtime_amount_kobo,is_active,created_at")
        .eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("welcome_airtime_claims")
        .select("id,status,network_name,phone,created_at")
        .eq("user_id", context.userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("paymentpoint_customer_identities").select("id").eq("user_id", context.userId),
      db.from("profiles").select("created_at").eq("id", context.userId).maybeSingle(),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);

    if (campaignResult.error || claimResult.error || identitiesResult.error) {
      throw new Error("Could not load your welcome airtime gift status.");
    }
    const campaign = campaignResult.data;
    if (!campaign) return null;

    const isAdmin = adminResult?.data === true;
    const profile = profileResult?.data;
    const userCreatedAt = profile?.created_at ? new Date(profile.created_at).getTime() : 0;
    const campaignCreatedAt = new Date(campaign.created_at).getTime();

    // Accounts created before campaign launched are ineligible (unless admin testing).
    // A missing profile timestamp fails closed rather than treating an old account as new.
    if (!isAdmin && (!userCreatedAt || userCreatedAt < campaignCreatedAt)) {
      return null;
    }

    const identityIds = (identitiesResult.data ?? []).map((row: { id: string }) => row.id);
    let hasVerifiedFundingAccount = false;
    if (identityIds.length) {
      const accountResult = await db.from("paymentpoint_dynamic_accounts")
        .select("id")
        .eq("user_id", context.userId)
        .in("identity_id", identityIds)
        .in("status", ["issued", "paid"])
        .not("account_number", "is", null)
        .limit(1)
        .maybeSingle();
      if (accountResult.error) throw new Error("Could not verify your dedicated funding account.");
      hasVerifiedFundingAccount = !!accountResult.data;
    }
    const claim = claimResult.data as { id: string; status: WelcomeStatus; network_name: string; phone: string; created_at: string } | null;
    return {
      campaignId: campaign.id as string,
      totalSlots: Number(campaign.total_slots),
      claimedSlots: Number(campaign.claimed_slots),
      remainingSlots: Math.max(0, Number(campaign.total_slots) - Number(campaign.claimed_slots)),
      amountKobo: Number(campaign.airtime_amount_kobo),
      hasVerifiedFundingAccount,
      claim: claim ? {
        status: claim.status,
        network: claim.network_name,
        phone: claim.phone,
        createdAt: claim.created_at,
      } : null,
    };
  });

export const claimWelcomeAirtime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    networkName: z.enum(["MTN", "Glo", "Airtel", "9mobile"]),
    phone: z.string().min(10).max(20),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const phone = normalizePhone(data.phone);
    const networkName = normalizeNetwork(data.networkName);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    // Match the same network mapping/provider precedence used by purchaseAirtime.
    const { data: mappings, error: mappingError } = await db.from("vtu_products")
      .select("id,provider_id,network_id,network_name,min_amount_kobo,max_amount_kobo,vtu_providers!inner(enabled,airtime_enabled,adapter)")
      .eq("service", "airtime")
      .eq("network_name", networkName)
      .eq("active", true)
      .eq("archived", false);
    if (mappingError) throw new Error("Could not verify the active airtime network mapping.");

    const mapping = (mappings ?? []).find((row: any) => {
      const provider = row.vtu_providers as { adapter: string } | null;
      return provider?.adapter === "bigisub";
    });
    const provider = mapping?.vtu_providers as { adapter: string } | null;
    if (!mapping || !provider || provider.adapter !== "bigisub") {
      throw new Error("Bigisub airtime is not enabled for this network yet.");
    }

    const amountKobo = 10000;
    if ((mapping.min_amount_kobo && amountKobo < Number(mapping.min_amount_kobo)) ||
        (mapping.max_amount_kobo && amountKobo > Number(mapping.max_amount_kobo))) {
      throw new Error("The selected provider does not support the ₦100 gift amount for this network.");
    }

    const { data: credentials, error: credentialsError } = await db.from("vtu_providers")
      .select("api_token_encrypted,transaction_pin_encrypted")
      .eq("id", mapping.provider_id).single();
    if (credentialsError || !credentials) throw new Error("Bigisub airtime credentials could not be loaded.");
    const bigisubToken = decryptProviderSecret(credentials.api_token_encrypted);
    const bigisubPin = decryptProviderSecret(credentials.transaction_pin_encrypted);
    if (!bigisubToken || !bigisubPin || !/^\d{4}$/.test(bigisubPin)) {
      throw new Error("Bigisub airtime credentials are incomplete.");
    }
    if (!BIGISUB_AIRTIME_NETWORK_IDS[networkName.toUpperCase()]) {
      throw new Error("Bigisub does not support the selected network.");
    }

    // The reservation RPC gets the user from auth.uid(); the browser cannot choose
    // another account or supply an identity ID.
    const { data: reservation, error: reserveError } = await (context.supabase as any).rpc(
      "welcome_airtime_reserve_slot",
      { _phone: phone, _network: networkName },
    );
    if (reserveError || !reservation?.success || !reservation.claim_id) {
      throw new Error(reserveError?.message || "Could not reserve a welcome airtime slot.");
    }
    const claimId = String(reservation.claim_id);
    if (!reservation.created) {
      const priorStatus = String(reservation.status) as WelcomeStatus;
      if (priorStatus === "successful") {
        return { status: "successful" as const, message: "Your welcome airtime gift has already been delivered." };
      }
      return {
        status: priorStatus === "uncertain" ? "uncertain" as const : "pending" as const,
        message: "Your welcome airtime claim is already being processed. Please do not submit it again.",
      };
    }

    const reference = `WELCOME-AIR-${claimId}`;
    const writeClaimContext = async () => {
      const { error } = await db.from("welcome_airtime_claims")
        .update({ provider_adapter: "bigisub", provider_message: "Preparing provider request.", updated_at: new Date().toISOString() })
        .eq("id", claimId).eq("user_id", context.userId).eq("status", "pending");
      if (error) throw new Error("Could not prepare the gift delivery record.");
    };
    const finalize = async (
      status: WelcomeStatus,
      message: string,
      providerReference: string | null = null,
    ) => {
      const { data: result, error } = await db.rpc("welcome_airtime_finalize_claim", {
        _claim_id: claimId,
        _status: status,
        _provider_adapter: "bigisub",
        _provider_reference: providerReference,
        _provider_message: message,
      });
      return !error && result?.success === true;
    };

    try {
      await writeClaimContext();
    } catch {
      const released = await finalize("failed", "Could not initialize the provider delivery record.");
      return {
        status: released ? "failed" as const : "pending" as const,
        message: released ? "We could not start delivery. Your slot has been released; please try again." : "Your slot is reserved while we verify the request. Contact support before retrying.",
      };
    }

    let requestSent = false;
    try {
      const network = BIGISUB_AIRTIME_NETWORK_IDS[networkName.toUpperCase()];
        requestSent = true;
        const response = await fetch("https://api.bigisub.ng/api/v2/vtu/airtime/purchase/", {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(25000),
          headers: {
            Authorization: `Token ${bigisubToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            network,
            phone_number: phone,
            amount: "100",
            airtime_type: "vtu",
            pin: bigisubPin,
          }),
        });
        const body = await response.json().catch(() => null) as {
          success?: boolean;
          data?: { transaction_id?: string; reference?: string; status?: string };
          message?: string;
        } | null;
        const providerReference = body?.data?.transaction_id ?? body?.data?.reference ?? null;
        const providerStatus = String(body?.data?.status ?? "").toLowerCase();
        const message = body?.message ?? "Bigisub did not provide a final delivery message.";

        if (response.ok && body?.success === true && providerStatus === "successful") {
          const saved = await finalize("successful", message, providerReference);
          return {
            status: saved ? "successful" as const : "pending" as const,
            message: saved ? "Your free ₦100 airtime has been delivered." : "The provider confirmed delivery. We are finishing the claim record; please do not retry.",
          };
        }
        if (providerStatus === "failed" || (!response.ok && response.status >= 400 && response.status < 500)) {
          const saved = await finalize("failed", message, providerReference);
          return {
            status: saved ? "failed" as const : "pending" as const,
            message: saved ? "The provider could not deliver the gift. Your slot has been released; you can try again." : "The provider rejected the request, but the slot release needs review. Please contact support.",
          };
        }
        const saved = await finalize(providerStatus === "processing" ? "pending" : "uncertain", message, providerReference);
        return {
          status: saved ? (providerStatus === "processing" ? "pending" as const : "uncertain" as const) : "pending" as const,
          message: "Your airtime request is awaiting provider confirmation. Please do not submit it again.",
        };
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 400) : "Airtime provider request failed.";
      const saved = await finalize(requestSent ? "uncertain" : "failed", message, null);
      if (!saved) {
        return { status: "pending" as const, message: "We could not confirm the delivery result. Your slot is still reserved; please contact support before retrying." };
      }
      return requestSent
        ? { status: "uncertain" as const, message: "We could not confirm whether the airtime was delivered. Your slot is reserved while this is checked. Please do not retry." }
        : { status: "failed" as const, message: "The airtime request could not be started. Your slot has been released; please try again." };
    }
  });


async function requireWelcomeAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId, _role: "admin",
  });
  if (error || !data) throw new Error("Administrator permission required.");
}

export const getPendingWelcomeAirtimeClaims = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireWelcomeAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("welcome_airtime_claims")
      .select("id,user_id,phone,network_name,amount_kobo,status,provider_adapter,provider_reference,provider_message,created_at,last_checked_at")
      .in("status", ["pending", "uncertain"])
      .order("created_at", { ascending: false }).limit(100);
    if (error) throw new Error("Could not load welcome airtime claims needing review.");
    return data ?? [];
  });

export const requeryWelcomeAirtimeClaim = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ claimId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireWelcomeAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: claim, error } = await db.from("welcome_airtime_claims")
      .select("id,status,provider_adapter,provider_reference,last_checked_at")
      .eq("id", data.claimId).maybeSingle();
    if (error || !claim) throw new Error("Welcome airtime claim was not found.");
    if (!["pending", "uncertain"].includes(claim.status)) return { status: claim.status, message: "This claim is already resolved." };
    if (claim.provider_adapter !== "bigisub") {
      throw new Error("This claim is not assigned to Bigisub.");
    }
    if (!claim.provider_reference) throw new Error("Bigisub has not supplied a transaction ID. Verify provider history before taking action.");
    if (claim.last_checked_at && Date.now() - new Date(claim.last_checked_at).getTime() < 30_000) {
      throw new Error("Please wait at least 30 seconds between provider status checks.");
    }
    const now = new Date().toISOString();
    const { error: stampError } = await db.from("welcome_airtime_claims")
      .update({ last_checked_at: now }).eq("id", claim.id).in("status", ["pending", "uncertain"]);
    if (stampError) throw new Error("Could not record the provider status check.");
    const { data: provider, error: providerError } = await db.from("vtu_providers")
      .select("api_token_encrypted").eq("adapter", "bigisub").maybeSingle();
    if (providerError || !provider) throw new Error("Bigisub provider configuration was not found.");
    const token = decryptProviderSecret(provider.api_token_encrypted);
    if (!token) throw new Error("Bigisub API token is unavailable.");
    const response = await fetch(
      `https://api.bigisub.ng/api/v2/anubis/transactions/${encodeURIComponent(claim.provider_reference)}/requery/`,
      {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Token ${token}`, Accept: "application/json" },
      },
    );
    const body = await response.json().catch(() => null) as {
      success?: boolean; data?: { new_status?: string; status?: string; message?: string }; message?: string;
    } | null;
    if (!response.ok || body?.success !== true) throw new Error(body?.message ?? `Bigisub status check failed (HTTP ${response.status}).`);
    const state = String(body.data?.new_status ?? body.data?.status ?? "").toLowerCase();
    const message = body.data?.message ?? body.message ?? "Provider status checked.";
    const finalStatus = state === "successful" || state === "failed"
      ? state
      : state === "processing" ? "pending" : "uncertain";
    const { data: settled, error: settleError } = await db.rpc("welcome_airtime_finalize_claim", {
      _claim_id: claim.id, _status: finalStatus, _provider_adapter: "bigisub",
      _provider_reference: claim.provider_reference, _provider_message: message,
    });
    if (settleError || settled?.success !== true) throw new Error("Provider result was received but the claim could not be updated. Review it before retrying.");
    return {
      status: finalStatus,
      message: finalStatus === "successful"
        ? "Bigisub confirms successful delivery."
        : finalStatus === "failed"
          ? "Bigisub confirms failure. The reserved campaign slot has been released."
          : "Bigisub has not confirmed a final result. Keep the slot reserved; do not resend.",
    };
  });



export const attachBigisubWelcomeProviderReference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    claimId: z.string().uuid(),
    providerReference: z.string().trim().min(2).max(160),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await requireWelcomeAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: claim, error } = await db.from("welcome_airtime_claims")
      .select("id,status,provider_adapter,provider_reference")
      .eq("id", data.claimId).maybeSingle();
    if (error || !claim) throw new Error("Welcome airtime claim was not found.");
    if (claim.provider_adapter !== "bigisub" || !["pending", "uncertain"].includes(claim.status)) {
      throw new Error("Only unresolved Bigisub welcome airtime claims can receive a provider transaction ID.");
    }
    const providerReference = data.providerReference.trim();
    if (claim.provider_reference) {
      if (claim.provider_reference === providerReference) {
        return { saved: true, message: "That Bigisub transaction ID is already attached." };
      }
      throw new Error("A provider transaction ID is already saved. Do not replace it without resolving the existing transaction.");
    }
    const { data: updated, error: updateError } = await db.from("welcome_airtime_claims")
      .update({ provider_reference: providerReference, updated_at: new Date().toISOString() })
      .eq("id", claim.id).is("provider_reference", null).in("status", ["pending", "uncertain"])
      .select("id").maybeSingle();
    if (updateError || !updated) throw new Error("Could not attach this Bigisub transaction ID. Refresh the review queue and check the record.");
    return { saved: true, message: "Bigisub transaction ID attached. You can now recheck its status." };
  });

export const getAdminWelcomeCampaign = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireWelcomeAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data, error } = await db
      .from("welcome_airtime_campaigns")
      .select("id, is_active, total_slots, claimed_slots, airtime_amount_kobo, updated_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw new Error("Could not load welcome airtime campaign.");
    return data;
  });

export const saveAdminWelcomeCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
      isActive: z.boolean(),
      totalSlots: z.number().int().min(1).max(5000),
      airtimeAmountNaira: z.number().int().min(50).max(2000),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireWelcomeAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    const { error } = await db
      .from("welcome_airtime_campaigns")
      .update({
        is_active: data.isActive,
        total_slots: data.totalSlots,
        airtime_amount_kobo: data.airtimeAmountNaira * 100,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    return { success: true };
  });
