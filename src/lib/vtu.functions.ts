import { createServerFn } from "@tanstack/react-start";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { productSchema, providerSchema } from "./vtu-schemas";

const credentialsKey = () => {
  const raw = process.env["VTU_CREDENTIALS_ENCRYPTION_KEY"];
  if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) {
    throw new Error("Provider credential encryption key is not configured (64-character hex key).");
  }
  return Buffer.from(raw, "hex");
};
function encryptProviderSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", credentialsKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
}
function decryptProviderSecret(value: string | null): string | null {
  if (!value) return null;
  const [ivHex, tagHex, encryptedHex] = value.split(":");
  if (!ivHex || !tagHex || !encryptedHex) throw new Error("Stored provider credential format is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", credentialsKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(encryptedHex, "hex")), decipher.final()]).toString("utf8");
}

export const getProviderControl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleError || !admin) throw new Error("Administrator permission required.");

    const [providers, products, audit] = await Promise.all([
      context.supabase.from("vtu_providers")
        .select("id,name,adapter,enabled,data_enabled,airtime_enabled,connection_status,last_authenticated_at,last_checked_at,last_error,api_token_encrypted,created_at")
        .order("created_at"),
      context.supabase.from("vtu_products").select("*").eq("archived", false).order("created_at"),
      context.supabase.from("vtu_configuration_audit").select("*").order("created_at", { ascending: false }).limit(30),
    ]);
    if (providers.error || products.error || audit.error) throw new Error("Could not load provider settings.");

    const { authenticateArewabundle } = await import("./arewabundle-account.server");
    const liveProviders = await Promise.all(providers.data.map(async (provider) => {
      const projected = {
        id: provider.id, name: provider.name, adapter: provider.adapter,
        enabled: provider.enabled, data_enabled: provider.data_enabled,
        airtime_enabled: provider.airtime_enabled, connection_status: provider.connection_status,
        last_authenticated_at: provider.last_authenticated_at, last_checked_at: provider.last_checked_at,
        last_error: provider.last_error, created_at: provider.created_at,
        balance_naira: null as number | null, balance_checked_at: null as string | null,
      };
      if (provider.adapter === "arewabundle") {
        try {
          const account = await authenticateArewabundle();
          const checkedAt = new Date().toISOString();
          return { ...projected, connection_status: "authenticated", last_error: null,
            balance_naira: account.balanceNaira, balance_checked_at: checkedAt,
            last_checked_at: checkedAt, last_authenticated_at: checkedAt };
        } catch {
          return { ...projected, connection_status: "error", last_error: "Live Arewabundle check failed. Test connection for details." };
        }
      }
      if (provider.adapter === "bigisub") {
        try {
          const token = decryptProviderSecret(provider.api_token_encrypted ?? null);
          if (token) {
            const response = await fetch("https://api.bigisub.ng/api/v2/financial/wallet/balance/", {
              method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000),
              headers: { Authorization: `Token ${token}`, Accept: "application/json" },
            });
            const body = await response.json().catch(() => null) as {
              success?: boolean; data?: { balance?: number | string };
            } | null;
            const balance = Number(body?.data?.balance);
            if (response.ok && body?.success === true && body.data?.balance !== undefined && Number.isFinite(balance)) {
              const checkedAt = new Date().toISOString();
              return { ...projected, connection_status: "authenticated", last_error: null,
                balance_naira: balance, balance_checked_at: checkedAt,
                last_checked_at: checkedAt, last_authenticated_at: checkedAt };
            }
            return { ...projected, connection_status: "error", last_error: "Live Bigisub wallet check failed. Test connection for details." };
          }
        } catch {
          return { ...projected, connection_status: "error", last_error: "Live Bigisub wallet check failed. Test connection for details." };
        }
      }
      return projected;
    }));
    return { providers: liveProviders, products: products.data, audit: audit.data };
  });
export const addProvider = createServerFn({ method: "POST" })
                                                                  .middleware([requireSupabaseAuth])
                                                                    .inputValidator((input) => providerSchema.parse(input))
                                                                      .handler(async ({ data, context }) => {
                                                                          const { data: admin } = await context.supabase.rpc("has_role", {
                                                                                _user_id: context.userId,
                                                                                      _role: "admin",
                                                                                          });
                                                                                              if (!admin) throw new Error("Administrator permission required.");
const result = await context.supabase.from("vtu_providers").insert(data).select("id").single();
    if (result.error) throw new Error("Could not add provider; each provider adapter can only be added once.");
        return result.data;
          });
          export const saveProduct = createServerFn({ method: "POST" })
            .middleware([requireSupabaseAuth])
              .inputValidator((input) => productSchema.parse(input))
                .handler(async ({ data, context }) => {
                    const { data: admin } = await context.supabase.rpc("has_role", {
                          _user_id: context.userId,
                                _role: "admin",
                                    });
                                        if (!admin) throw new Error("Administrator permission required.");
const { id, ...values } = data;
    const canonicalNetwork = values.service === "airtime"
      ? normalizeAirtimeNetworkName(values.network_name)
      : values.network_name.trim();
    const normalizedValues = {
      ...values,
      network_name: canonicalNetwork,
      ...(values.service === "airtime"
        ? { network_id: BIGISUB_AIRTIME_NETWORK_IDS[canonicalNetwork.toUpperCase()] ?? values.network_id }
        : {}),
    };
    if (values.service === "airtime") {
      const duplicateQuery = context.supabase.from("vtu_products")
        .select("id").eq("provider_id", values.provider_id).eq("service", "airtime")
        .eq("network_name", canonicalNetwork).eq("archived", false);
      const duplicate = id ? await duplicateQuery.neq("id", id).maybeSingle() : await duplicateQuery.maybeSingle();
      if (duplicate.error) throw new Error("Could not verify duplicate airtime network mappings.");
      if (duplicate.data) throw new Error(`An airtime mapping for ${canonicalNetwork} already exists. Edit the existing mapping instead.`);
    }
    const result = id
      ? await context.supabase.from("vtu_products").update(normalizedValues as any).eq("id", id).select("id").single()
      : await context.supabase.from("vtu_products").insert(normalizedValues as any).select("id").single();
    if (result.error) throw new Error(result.error.message || "Could not save this mapping.");
    return result.data;
                          });
                          export const archiveProduct = createServerFn({ method: "POST" })
                            .middleware([requireSupabaseAuth])
                              .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
                                .handler(async ({ data, context }) => {
                                    const { data: admin } = await context.supabase.rpc("has_role", {
                                          _user_id: context.userId,
                                                _role: "admin",
                                                    });
                                                        if (!admin) throw new Error("Administrator permission required.");
const result = await context.supabase.from("vtu_products").update({ archived: true, active: false }).eq("id", data.id).select("id").single();
    if (result.error) throw new Error("Could not remove the mapping.");
        return { removed: true };
          });

          export const setProviderServiceAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    id: z.string().uuid(),
    enabled: z.boolean(),
    dataEnabled: z.boolean(),
    airtimeEnabled: z.boolean(),
  }).refine((v) => v.enabled || (!v.dataEnabled && !v.airtimeEnabled), {
    message: "A provider must be enabled before its services can be enabled.",
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: provider, error: providerError } = await supabaseAdmin.from("vtu_providers")
      .select("id,adapter,connection_status,api_token_encrypted,transaction_pin_encrypted").eq("id", data.id).maybeSingle();
    if (providerError || !provider) throw new Error("Provider was not found.");
    if (provider.adapter === "bigisub" && data.enabled && data.dataEnabled &&
        (provider.connection_status !== "authenticated" || !provider.api_token_encrypted || !provider.transaction_pin_encrypted)) {
      throw new Error("Test the Bigisub connection and save both API token and transaction PIN before enabling data purchases.");
    }
    if (provider.adapter === "unimplemented" && (data.dataEnabled || data.airtimeEnabled)) {
      throw new Error("This provider adapter is not implemented and cannot accept purchases.");
    }
    const { error } = await supabaseAdmin.from("vtu_providers").update({
      enabled: data.enabled,
      data_enabled: data.enabled && data.dataEnabled,
      airtime_enabled: data.enabled && data.airtimeEnabled,
    }).eq("id", data.id);
    if (error) throw new Error("Could not update provider service availability.");
    return { saved: true };
  });

export const saveProviderCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    id: z.string().uuid(),
    apiToken: z.string().trim().min(1).max(5000).optional(),
    transactionPin: z.string().trim().min(1).max(100).optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!admin) throw new Error("Administrator permission required.");
    if (!data.apiToken && !data.transactionPin) throw new Error("Enter at least one credential to save.");
    const update: Record<string, string> = {};
    if (data.apiToken) update["api_token_encrypted"] = encryptProviderSecret(data.apiToken);
    if (data.transactionPin) update["transaction_pin_encrypted"] = encryptProviderSecret(data.transactionPin);
    const result = await (context.supabase.from("vtu_providers") as any).update(update).eq("id", data.id).select("id").single();
    if (result.error) throw new Error("Could not save encrypted provider credentials.");
    return { saved: true };
  });

export const deleteProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const products = await supabaseAdmin.from("vtu_products").delete().eq("provider_id", data.id);
    if (products.error) throw new Error("Could not remove provider mappings.");
    const provider = await supabaseAdmin.from("vtu_providers").delete().eq("id", data.id).select("id").single();
    if (provider.error) throw new Error("Could not delete provider.");
    return { deleted: true };
  });

export const testProviderConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!admin) throw new Error("Administrator permission required.");

    const { data: provider } = await context.supabase
      .from("vtu_providers")
      .select("*")
      .eq("id", data.id)
      .single();

    let ok = false;
    let status: "authenticated" | "error" | "not_configured" = "not_configured";
    let message = "Provider credentials are not configured.";

    if (provider?.adapter === "arewabundle") {
      status = "error";
      try {
        const { authenticateArewabundle } = await import("./arewabundle-account.server");
        const account = await authenticateArewabundle();
        ok = true;
        status = "authenticated";
        message = account.balanceNaira !== null
          ? `Arewabundle connected. Provider wallet balance: ₦${account.balanceNaira.toLocaleString("en-NG", { minimumFractionDigits: 2 })}.`
          : "Arewabundle connected. Provider balance was not supplied.";
      } catch {
        message = "Arewabundle authentication could not be completed. Check the linked account credentials and try again.";
      }
    } else if (provider?.adapter === "bigisub") {
      const token = decryptProviderSecret((provider as unknown as { api_token_encrypted?: string | null } | null)?.api_token_encrypted ?? null);
      if (token) {
        status = "error";
        try {
          const response = await fetch("https://api.bigisub.ng/api/v2/financial/wallet/balance/", {
            method: "GET",
            redirect: "manual",
            signal: AbortSignal.timeout(15000),
            headers: { Authorization: `Token ${token}`, Accept: "application/json" },
          });
          const body = await response.json().catch(() => null) as {
            success?: boolean;
            data?: { balance?: number | string; pending_amount?: number | string };
            message?: string;
          } | null;
          ok = response.ok && body?.success === true && body.data?.balance !== undefined;
          if (ok) {
            status = "authenticated";
            const balance = Number(body?.data?.balance);
            message = Number.isFinite(balance)
              ? `Bigisub token verified. Provider wallet balance: ₦${balance.toLocaleString("en-NG")}.`
              : "Bigisub token verified and wallet endpoint responded.";
          } else {
            const safeDetail = typeof body?.message === "string" ? body.message.slice(0, 180) : "";
            message = `Bigisub wallet check failed (HTTP ${response.status})${safeDetail ? `: ${safeDetail}` : ""}. Check token validity and Bigisub API access.`;
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          const safeDetail = detail.replace(/token[^\s]*/gi, "[redacted]").slice(0, 180);
          message = `Bigisub wallet check could not complete: ${safeDetail || "Unknown connection error"}.`;
        }
      }
    } else {
      message = "This provider has no implemented connection.";
    }

    const now = new Date().toISOString();
    const savedCheck = await context.supabase.from("vtu_providers").update({
      connection_status: status,
      last_checked_at: now,
      last_error: ok ? null : message,
      ...(ok ? { last_authenticated_at: now } : {}),
    }).eq("id", data.id);
    if (savedCheck.error) throw new Error("Connection checked, but its status could not be saved. Refresh and try again.");

    return { ok, message };
  });
export const adjustCustomerWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
    .inputValidator((input) =>
        z.object({
              userId: z.string().uuid(),
                    category: z.enum(["deposit", "promotional", "reward"]),
                          amountNaira: z.number().positive().max(1000000),
                                action: z.enum(["credit", "debit"]),
                                      description: z.string().min(2).max(120),
                                          }).parse(input)
                                            )
                                              .handler(async ({ data, context }) => {
                                                  const { data: admin } = await context.supabase.rpc("has_role", {
                                                        _user_id: context.userId,
                                                              _role: "admin",
                                                                  });
                                                                      if (!admin) throw new Error("Administrator permission required.");
const kobo = Math.round(data.amountNaira * 100);
    const amountKobo = data.action === "credit" ? kobo : -kobo;
        const ref = `manual:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
                const { data: txnId, error } = await supabaseAdmin.rpc("wallet_post", {
                      _user_id: data.userId,
                            _category: data.category,
                                  _amount_kobo: amountKobo,
                                        _reference: ref,
                                              _description: data.description,
                                                  });

                                                      if (error) throw new Error(error.message || "Failed to update wallet balance.");
                                                          return { success: true, txnId };
                                                            });
export const getRecentPurchaseRecipients = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("vtu_purchase_attempts")
      .select("phone,network_name,service,created_at")
      .or(`user_id.eq.${context.userId},recipient_user_id.eq.${context.userId}`)
      .eq("status", "successful")
      .in("service", ["data", "airtime"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error("Could not load your recent recipient numbers.");
    const seen = new Set<string>();
    return (data ?? []).filter((row) => {
      const phone = normalizePhone(row.phone ?? "");
      const network = (row.network_name ?? "").toLowerCase();
      const key = `${network}:${phone}`;
      if (!/^0[789][01]\d{8}$/.test(phone) || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((row) => ({ phone: normalizePhone(row.phone ?? ""), networkName: row.network_name, service: row.service }));
  });

export const getCustomerProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: products, error } = await supabaseAdmin.from("vtu_products")
      .select("id,provider_id,service,network_name,network_id,plan_name,plan_type,validity,selling_price_kobo,min_amount_kobo,max_amount_kobo")
      .eq("active", true).eq("archived", false).order("selling_price_kobo", { ascending: true });
    if (error) throw new Error("Could not load products.");
    const providerIds=[...new Set((products??[]).map(p=>p.provider_id))];
    const {data:providers,error:providerError}=await supabaseAdmin.from("vtu_providers")
      .select("id,enabled,data_enabled,airtime_enabled").in("id",providerIds);
    if(providerError)throw new Error("Could not verify product provider availability.");
    const providerMap=new Map((providers??[]).map(p=>[p.id,p]));
    const visible=(products??[]).filter(p=>{const provider=providerMap.get(p.provider_id);return !!provider&&provider.enabled&&(p.service==="data"?provider.data_enabled:provider.airtime_enabled);})
      .map(({provider_id,...p})=>p);
    return {products:visible,purchasesAvailable:true};
  });
const BIGISUB_AIRTIME_NETWORK_IDS: Record<string, number> = { MTN: 1, GLO: 2, AIRTEL: 3, "9MOBILE": 4 };
function normalizeAirtimeNetworkName(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (cleaned === "9MOBILE" || cleaned === "9MOB" || cleaned === "ETISALAT") return "9mobile";
  if (cleaned === "GLO") return "Glo";
  if (cleaned === "AIRTEL") return "Airtel";
  if (cleaned === "MTN") return "MTN";
  return raw.trim();
}
function normalizePhone(raw: string): string {
      const cleaned = raw.replace(/\D/g, "");
        if (cleaned.startsWith("0") && cleaned.length === 11) {
            return cleaned;
              }
                if (cleaned.startsWith("234") && cleaned.length === 13) {
                    return "0" + cleaned.slice(3);
                      }
                        if (cleaned.length === 10) {
                            return "0" + cleaned;
                              }
                                return cleaned;
                                }
                                export const purchaseAirtime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    networkId: z.number().int().positive(),
    networkName: z.string().min(1),
    phone: z.string().min(10).max(15),
    amountNaira: z.number().int().min(50).max(10000),
    requestId: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const phone = normalizePhone(data.phone);
    if (!/^0\d{10}$/.test(phone)) throw new Error("Invalid Nigerian phone number. Example: 08012345678");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: mappings, error: mappingError } = await supabaseAdmin
      .from("vtu_products")
      .select("id, provider_id, network_id, network_name, min_amount_kobo, max_amount_kobo, vtu_providers!inner(enabled, airtime_enabled, adapter)")
      .eq("service", "airtime")
      .eq("network_name", normalizeAirtimeNetworkName(data.networkName))
      .eq("active", true)
      .eq("archived", false);

    // An active airtime mapping is the admin's explicit approval for that network.
    // Bigisub credentials are saved separately; don't require a successful wallet
    // connection test to allow a mapped purchase attempt (the test endpoint may fail
    // even when the provider's purchase endpoint works).
    const eligible = (mappings ?? []).filter((row) => {
      const p = row.vtu_providers as { enabled: boolean; airtime_enabled: boolean; adapter: string } | null;
      return p?.adapter === "bigisub" || (p?.enabled && p.airtime_enabled && p.adapter === "arewabundle");
    });
    const serviceMapping = eligible.find((row) => (row.vtu_providers as { adapter: string }).adapter === "bigisub")
      ?? eligible.find((row) => (row.vtu_providers as { adapter: string }).adapter === "arewabundle");
    const providerSettings = serviceMapping?.vtu_providers as
      | { enabled: boolean; airtime_enabled: boolean; adapter: string }
      | null;
    const providerCredentials = providerSettings?.adapter === "bigisub" && serviceMapping
      ? await supabaseAdmin.from("vtu_providers").select("*").eq("id", serviceMapping.provider_id).single()
      : null;
    const bigisubSecrets = providerCredentials?.data as unknown as
      | { api_token_encrypted: string | null; transaction_pin_encrypted: string | null }
      | null;

    if (mappingError || !serviceMapping || !providerSettings) {
      throw new Error("Airtime purchases are not enabled for this network yet. Your wallet has not been charged.");
    }
    const amountKobo = data.amountNaira * 100;
    if ((serviceMapping.min_amount_kobo && amountKobo < serviceMapping.min_amount_kobo) ||
        (serviceMapping.max_amount_kobo && amountKobo > serviceMapping.max_amount_kobo)) {
      throw new Error("This amount is outside the provider's configured limits. Your wallet has not been charged.");
    }

    const purchaseRef = `AIR-${crypto.randomUUID()}`;
    const attemptInsert = await supabaseAdmin.from("vtu_purchase_attempts").insert({
      reference: purchaseRef, request_id: data.requestId, user_id: context.userId, service: "airtime", provider: providerSettings.adapter,
      network_name: normalizeAirtimeNetworkName(data.networkName), phone, amount_kobo: amountKobo, status: "initiated",
    });
    if (attemptInsert.error) {
      const byRequestId = await supabaseAdmin.from("vtu_purchase_attempts").select("reference,status,provider_message")
        .eq("user_id", context.userId).eq("request_id", data.requestId).maybeSingle();
      const byFingerprint = byRequestId.data ? null : await supabaseAdmin.from("vtu_purchase_attempts").select("reference,status,provider_message")
        .eq("user_id", context.userId).eq("service", "airtime")
        .eq("network_name", normalizeAirtimeNetworkName(data.networkName)).eq("phone", phone).eq("amount_kobo", amountKobo)
        .in("status", ["initiated", "debited", "pending", "uncertain", "refund_failed"]).maybeSingle();
      const existing = byRequestId.data ?? byFingerprint?.data ?? null;
      if (byRequestId.error || byFingerprint?.error) throw new Error("Could not verify a previous request. Your wallet has not been charged by this attempt.");
      if (existing) {
        if (existing.status === "successful") return { success: true, message: "This purchase request was already completed. It was not sent again.", reference: existing.reference };
        if (existing.status === "refunded") throw new Error(`REFUNDED: This prior request was refunded and was not resubmitted. Reference: ${existing.reference}`);
        if (existing.status === "refund_failed") throw new Error(`Refund failed verification for this prior request. Contact support. Reference: ${existing.reference}`);
        throw new Error(`PENDING: A matching purchase is already unresolved. Do not retry. Reference: ${existing.reference}`);
      }
      throw new Error("Could not initialize transaction safety record. Your wallet has not been charged.");
    }
    const { error: debitError } = await supabaseAdmin.rpc("wallet_post", {
      _user_id: context.userId,
      _category: "purchase",
      _amount_kobo: -amountKobo,
      _reference: purchaseRef,
      _description: `Airtime: ₦${data.amountNaira} to ${phone} (${data.networkName})`,
    });
    if (debitError) {
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "debit_failed", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
      throw new Error("Wallet debit failed. No provider request was sent.");
    }
    await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "debited", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);

    const refund = async (reason: string) => {
      const { error } = await supabaseAdmin.rpc("wallet_post", {
        _user_id: context.userId,
        _category: "refund",
        _amount_kobo: amountKobo,
        _reference: `refund:${purchaseRef}`,
        _description: `Refund: ${reason}`,
      });
      const posted = error ? null : await supabaseAdmin.from("wallet_transactions")
        .select("user_id,category,amount_kobo").eq("reference", `refund:${purchaseRef}`).maybeSingle();
      const verified = !error && !posted?.error && posted?.data?.user_id === context.userId &&
        posted?.data?.category === "refund" && Number(posted?.data?.amount_kobo) === amountKobo;
      if (!verified) {
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "refund_failed", provider_message: reason.slice(0, 300), updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        throw new Error(`Refund could not be verified. Contact support with reference ${purchaseRef}.`);
      }
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "refunded", provider_message: reason.slice(0, 300), updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
    };

    if (providerSettings.adapter === "bigisub") {
      const pendingInsert = await supabaseAdmin.from("bigisub_airtime_pending").insert({
        reference: purchaseRef, user_id: context.userId, network_name: data.networkName,
        phone, amount_naira: data.amountNaira, status: "pending",
      });
      if (pendingInsert.error) {
        await refund("Could not create pending transaction tracking record before provider request");
        throw new Error("Transaction tracking could not be initialized. Wallet debit was reversed; no provider request was sent.");
      }
      const token = decryptProviderSecret(bigisubSecrets?.api_token_encrypted ?? null);
      const pin = decryptProviderSecret(bigisubSecrets?.transaction_pin_encrypted ?? null);
      if (!token || !pin) {
        await refund("Bigisub credentials missing before request");
        await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "refunded", last_checked_at: new Date().toISOString(), provider_message: "Credentials missing before provider request; wallet refund verified" }).eq("reference", purchaseRef);
        throw new Error("Bigisub is not configured. Wallet debit was reversed.");
      }
      const network = BIGISUB_AIRTIME_NETWORK_IDS[normalizeAirtimeNetworkName(data.networkName).toUpperCase()];
      if (!network) {
        await refund("Unsupported Bigisub network name");
        await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "refunded", last_checked_at: new Date().toISOString(), provider_message: "Unsupported network before provider request; wallet refund verified" }).eq("reference", purchaseRef);
        throw new Error("Selected network is not supported by Bigisub. Wallet debit was reversed.");
      }
      try {
        const response = await fetch("https://api.bigisub.ng/api/v2/vtu/airtime/purchase/", {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(25000),
          headers: {
            Authorization: `Token ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            network,
            phone_number: phone,
            amount: String(data.amountNaira),
            airtime_type: "vtu",
            pin,
          }),
        });
        const body = await response.json().catch(() => null) as {
          success?: boolean;
          data?: { transaction_id?: string; reference?: string; status?: string };
          message?: string;
        } | null;
        const providerTxnId = body?.data?.transaction_id ?? body?.data?.reference ?? null;
        if (providerTxnId) {
          await supabaseAdmin.from("bigisub_airtime_pending").update({
            provider_transaction_id: providerTxnId,
            provider_message: body?.message ?? null,
          }).eq("reference", purchaseRef);
        }
        if (response.ok && body?.success === true && body.data?.status === "successful") {
          await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "successful", provider_reference: providerTxnId, provider_message: body?.message ?? "Purchase successful", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
          await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "successful", last_checked_at: new Date().toISOString(), provider_message: body?.message ?? "Purchase successful" }).eq("reference", purchaseRef);
          return {
            success: true,
            message: `₦${data.amountNaira} airtime request succeeded for ${phone}. Provider reference: ${providerTxnId ?? "received"}`,
            reference: purchaseRef,
            providerReference: providerTxnId,
          };
        }
        if (body?.data?.status === "processing") {
          await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "pending", provider_reference: providerTxnId, provider_message: body?.message ?? "Provider reports processing", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
          await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "pending", last_checked_at: new Date().toISOString(), provider_message: body?.message ?? "Provider reports processing" }).eq("reference", purchaseRef);
          throw new Error(`PENDING: Bigisub transaction is processing. Do not retry. Reference: ${providerTxnId ?? purchaseRef}`);
        }
        if (body?.data?.status === "failed" || (!response.ok && response.status >= 400 && response.status < 500)) {
          await refund(body?.message ?? `Bigisub rejected request (HTTP ${response.status})`);
          await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "refunded", last_checked_at: new Date().toISOString(), provider_message: body?.message ?? "Provider rejected; wallet refunded" }).eq("reference", purchaseRef);
          throw new Error(`REFUNDED: ${body?.message ?? "Bigisub rejected the airtime request. Wallet debit was reversed."}`);
        }
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "uncertain", provider_reference: providerTxnId, provider_message: body?.message ?? `Uncertain response HTTP ${response.status}`, updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "uncertain", last_checked_at: new Date().toISOString(), provider_message: body?.message ?? `Uncertain response HTTP ${response.status}` }).eq("reference", purchaseRef);
        throw new Error(`PENDING: Bigisub returned an uncertain result. Do not retry. Reference: ${providerTxnId ?? purchaseRef}`);
      } catch (error) {
        if (error instanceof Error && (error.message.startsWith("REFUNDED:") || error.message.startsWith("PENDING:") || error.message.includes("Refund could not be verified"))) throw error;
        const uncertainty = error instanceof Error ? error.message.slice(0, 300) : "Request outcome uncertain; no provider transaction ID returned";
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "uncertain", provider_message: uncertainty, updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "uncertain", last_checked_at: new Date().toISOString(), provider_message: uncertainty }).eq("reference", purchaseRef);
        throw new Error(`PENDING: Bigisub response uncertain; wallet not automatically refunded. Do not retry. Reference: ${purchaseRef}`);
      }
    }

    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_AREWABUNDLE_ACCOUNT_API_KEY"];
    if (!gatewayKey || !connectionKey) {
      await refund("Arewabundle credentials missing before request");
      throw new Error("Arewabundle is not configured. Wallet debit was reversed.");
    }
    let airtimeProviderPurchaseRequestSent = false;
    try {
      const { authenticateArewabundle } = await import("./arewabundle-account.server");
      const account = await authenticateArewabundle();
      airtimeProviderPurchaseRequestSent = true;
      const response = await fetch("https://api.arewabundle.com.ng/api/topup", {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: `Token ${account.accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          network: serviceMapping.network_id,
          phone,
          plan_type: "VTU",
          bypass: false,
          amount: data.amountNaira,
          "request-id": purchaseRef,
        }),
      });
      const body = await response.json().catch(() => null) as { status?: string; message?: string } | null;
      if (response.ok && body?.status === "success") {
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "successful", provider_message: body.message ?? "Provider reported success", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        return { success: true, message: `₦${data.amountNaira} airtime request succeeded for ${phone}.`, reference: purchaseRef };
      }
      if (body?.status === "fail") {
        await refund(body.message ?? "Arewabundle reported failure");
        throw new Error(`REFUNDED: ${body.message ?? "Arewabundle failed the request. Wallet debit was reversed."}`);
      }
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "uncertain", provider_message: body?.message ?? `HTTP ${response.status} / undocumented status`, updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
      throw new Error(`PENDING: Provider response uncertain. Do not retry. Reference: ${purchaseRef}`);
    } catch (error) {
      if (error instanceof Error && (error.message.startsWith("REFUNDED:") || error.message.startsWith("PENDING:") || error.message.includes("Refund could not be verified"))) throw error;
      if (!airtimeProviderPurchaseRequestSent) {
        await refund("Provider authentication failed before airtime request was sent");
        throw new Error("REFUNDED: Provider authentication did not complete. Wallet refund verified.");
      }
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "uncertain", provider_message: error instanceof Error ? error.message.slice(0, 300) : "Unknown outcome", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
      throw new Error(`PENDING: Airtime outcome uncertain. Wallet not automatically refunded. Do not retry. Reference: ${purchaseRef}`);
    }
  });

export const getPendingVtuPurchases = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || !admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error: listError } = await supabaseAdmin.from("vtu_purchase_attempts")
      .select("reference,user_id,service,provider,product_id,network_name,phone,amount_kobo,status,provider_reference,provider_message,created_at,updated_at")
      .in("status", ["initiated", "debited", "pending", "uncertain", "refund_failed"])
      .order("created_at", { ascending: false }).limit(100);
    if (listError) throw new Error("Could not load pending VTU purchases.");
    return data ?? [];
  });

export const getPendingBigisubAirtime = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || !admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error: listError } = await supabaseAdmin.from("bigisub_airtime_pending")
      .select("reference,user_id,provider_transaction_id,network_name,phone,amount_naira,status,provider_message,created_at,last_checked_at")
      .in("status", ["pending", "uncertain"]).order("created_at", { ascending: false }).limit(100);
    if (listError) throw new Error("Could not load pending Bigisub airtime transactions.");
    return data ?? [];
  });

export const registerPendingFromWalletReference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().min(8).max(100) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || !admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ledger, error: ledgerError } = await supabaseAdmin.from("wallet_transactions")
      .select("user_id,amount_kobo,description,reference").eq("reference", data.reference).eq("category", "purchase").single();
    if (ledgerError || !ledger) throw new Error("Purchase ledger reference not found.");
    if (!ledger.description.startsWith("Airtime:")) throw new Error("This reference is not an airtime purchase.");
    const phoneMatch = ledger.description.match(/to (0\d{10})/);
    const networkMatch = ledger.description.match(/\(([^)]+)\)$/);
    if (!phoneMatch?.[1] || !networkMatch?.[1]) throw new Error("Could not read recipient/network from ledger description.");
    const { error: insertError } = await supabaseAdmin.from("bigisub_airtime_pending").upsert({
      reference: ledger.reference, user_id: ledger.user_id, network_name: networkMatch[1], phone: phoneMatch[1],
      amount_naira: Math.abs(Number(ledger.amount_kobo)) / 100, status: "uncertain",
      provider_message: "Imported older pending transaction. Add provider transaction ID to reconcile.",
    }, { onConflict: "reference", ignoreDuplicates: true });
    if (insertError) throw new Error("Could not register pending transaction.");
    return { ok: true };
  });

export const attachBigisubTransactionId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().min(1), providerTransactionId: z.string().min(2).max(100) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || !admin) throw new Error("Administrator permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: updateError } = await supabaseAdmin.from("bigisub_airtime_pending")
      .update({ provider_transaction_id: data.providerTransactionId.trim(), status: "pending", provider_message: "Provider transaction ID added for reconciliation" })
      .eq("reference", data.reference).in("status", ["pending", "uncertain"]);
    if (updateError) throw new Error("Could not save Bigisub transaction ID.");
    return { ok: true };
  });

export const requeryBigisubAirtime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ reference: z.string().min(1), confirmMatch: z.literal(true) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: admin, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (error || !admin) throw new Error("Administrator permission required.");
    if (data.confirmMatch !== true) throw new Error("Verify the provider transaction recipient and amount before rechecking.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: pending, error: pendingError } = await supabaseAdmin.from("bigisub_airtime_pending")
      .select("*").eq("reference", data.reference).single();
    if (pendingError || !pending) throw new Error("Pending transaction not found.");
    if (!pending.provider_transaction_id) throw new Error("Add the provider's transaction ID from Bigisub transaction history before rechecking.");
    if (pending.status === "successful" || pending.status === "refunded") return { status: pending.status, message: "This transaction is already resolved." };
    if (pending.last_checked_at && Date.now() - new Date(pending.last_checked_at).getTime() < 30000) {
      throw new Error("Please wait at least 30 seconds between provider status checks.");
    }
    const { data: provider } = await supabaseAdmin.from("vtu_providers").select("api_token_encrypted")
      .eq("adapter", "bigisub").maybeSingle();
    const token = decryptProviderSecret(provider?.api_token_encrypted ?? null);
    if (!token) throw new Error("Bigisub API token is unavailable.");
    const response = await fetch(`https://api.bigisub.ng/api/v2/anubis/transactions/${encodeURIComponent(pending.provider_transaction_id)}/requery/`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Token ${token}`, Accept: "application/json" },
    });
    const body = await response.json().catch(() => null) as { success?: boolean; data?: { new_status?: string; status?: string; message?: string }; message?: string } | null;
    if (!response.ok || body?.success !== true) throw new Error(body?.message ?? `Bigisub requery failed (HTTP ${response.status}).`);
    const status = body.data?.new_status ?? body.data?.status ?? "";
    const message = body.data?.message ?? body.message ?? "Status checked.";
    const now = new Date().toISOString();
    if (status === "successful") {
      await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "successful", last_checked_at: now, provider_message: message }).eq("reference", data.reference);
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "successful", provider_message: message, updated_at: now }).eq("reference", data.reference);
      return { status, message };
    }
    if (status === "failed") {
      const { error: refundError } = await supabaseAdmin.rpc("wallet_post", {
        _user_id: pending.user_id, _category: "refund", _amount_kobo: pending.amount_naira * 100,
        _reference: `refund:${pending.reference}`, _description: `Refund confirmed failed Bigisub airtime ${pending.reference}`,
      });
      const posted = refundError ? null : await supabaseAdmin.from("wallet_transactions")
        .select("user_id,category,amount_kobo").eq("reference", `refund:${pending.reference}`).maybeSingle();
      const verified = !refundError && !posted?.error && posted?.data?.user_id === pending.user_id &&
        posted?.data?.category === "refund" && Number(posted?.data?.amount_kobo) === pending.amount_naira * 100;
      if (!verified) {
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "refund_failed", provider_message: "Bigisub failure confirmed; refund ledger verification failed", updated_at: now }).eq("reference", data.reference);
        throw new Error("Bigisub confirmed failure, but the customer refund could not be verified. Contact support immediately.");
      }
      await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "refunded", last_checked_at: now, provider_message: `${message} Customer wallet refund verified.` }).eq("reference", data.reference);
      await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "refunded", provider_message: message, updated_at: now }).eq("reference", data.reference);
      return { status: "refunded", message: `${message} Customer wallet refund verified.` };
    }
    await supabaseAdmin.from("bigisub_airtime_pending").update({ status: "pending", last_checked_at: now, provider_message: message }).eq("reference", data.reference);
    await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "pending", provider_message: message, updated_at: now }).eq("reference", data.reference);
    return { status: "pending", message: message || "Still processing. Wait before checking again." };
  });

const dataPurchaseStartSchema = z.object({
  reference: z.string(),
  status: z.string(),
  amount_kobo: z.coerce.number().positive(),
  plan_name: z.string().optional(),
  network_name: z.string().optional(),
  network_id: z.coerce.number().int().positive().optional(),
  data_plan_id: z.coerce.number().int().positive().optional(),
  phone: z.string().optional(),
  already_existing: z.boolean(),
  should_send: z.boolean(),
});
const arewabundleSettlementSchema = z.object({
  matched: z.boolean(),
  status: z.string().optional(),
});

export const purchaseData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    productId: z.string().uuid(),
    phone: z.string().min(10).max(15),
    requestId: z.string().uuid(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const phone = normalizePhone(data.phone);
    if (!/^0\d{10}$/.test(phone)) {
      throw new Error("Enter a valid Nigerian phone number, for example 08012345678.");
    }

    // Bigisub data purchases use the provider credentials already encrypted
    // in vtu_providers. This branch is server-only; no provider secret reaches the browser.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: product, error: productError } = await (supabaseAdmin as any)
      .from("vtu_products")
      .select("id,provider_id,service,network_name,network_id,plan_name,data_plan_id,selling_price_kobo,active,archived,vtu_providers!inner(id,adapter,enabled,data_enabled,api_token_encrypted,transaction_pin_encrypted)")
      .eq("id", data.productId)
      .eq("service", "data")
      .eq("active", true)
      .eq("archived", false)
      .maybeSingle();

    if (productError) throw new Error("Could not verify the selected data plan.");
    const provider = product?.vtu_providers as {
      id: string; adapter: string; enabled: boolean; data_enabled: boolean;
      api_token_encrypted: string | null; transaction_pin_encrypted: string | null;
    } | null;

    if (product && provider?.adapter === "bigisub") {
      if (!provider.enabled || !provider.data_enabled) {
        throw new Error("Bigisub data purchases are not enabled yet. Your wallet has not been charged.");
      }
      const networkIds: Record<string, number> = { MTN: 1, GLO: 2, AIRTEL: 3, "9MOBILE": 4 };
      const expectedNetworkId = networkIds[String(product.network_name).trim().toUpperCase().replace(/\s+/g, "")];
      const network = Number(product.network_id);
      const plan = Number(product.data_plan_id);
      const amountKobo = Number(product.selling_price_kobo);
      if (!expectedNetworkId || network !== expectedNetworkId || !Number.isInteger(plan) || plan <= 0 ||
          !Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
        throw new Error("The Bigisub plan mapping is incomplete or does not match its network. Your wallet has not been charged.");
      }

      const token = decryptProviderSecret(provider.api_token_encrypted);
      const pin = decryptProviderSecret(provider.transaction_pin_encrypted);
      if (!token || !pin || !/^\d{4}$/.test(pin)) {
        throw new Error("Bigisub credentials are incomplete. Your wallet has not been charged.");
      }

      const purchaseRef = `DATA-${crypto.randomUUID()}`;
      const attemptInsert = await supabaseAdmin.from("vtu_purchase_attempts").insert({
        reference: purchaseRef,
        request_id: data.requestId,
        user_id: context.userId,
        service: "data",
        provider: "bigisub",
        product_id: product.id,
        network_name: product.network_name,
        phone,
        amount_kobo: amountKobo,
        status: "initiated",
      });
      if (attemptInsert.error) {
        const { data: existing, error: existingError } = await supabaseAdmin.from("vtu_purchase_attempts")
          .select("reference,status")
          .eq("user_id", context.userId)
          .eq("request_id", data.requestId)
          .maybeSingle();
        if (existingError) throw new Error("Could not verify an earlier data purchase. Check your wallet before retrying.");
        if (existing?.status === "successful") {
          return { success: true, status: "success" as const, reference: existing.reference, message: "This data purchase was already confirmed and was not sent again." };
        }
        if (existing) throw new Error(`PENDING: This purchase already exists and will not be sent again. Reference: ${existing.reference}`);
        throw new Error("A matching data purchase is already being processed, or its safety record could not be created. Do not retry yet.");
      }

      const { error: debitError } = await supabaseAdmin.rpc("wallet_post_to_account", {
        _wallet_type: "data",
        _user_id: context.userId,
        _category: "purchase",
        _amount_kobo: -amountKobo,
        _reference: purchaseRef,
        _description: `Data: ${product.plan_name} to ${phone} (${product.network_name})`,
      });
      if (debitError) {
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "debit_failed", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        if ((debitError.message?.includes("Insufficient wallet balance") || debitError.message?.includes("Insufficient Data Wallet balance"))) {
          throw new Error("Insufficient wallet balance. No Bigisub request was sent.");
        }
        throw new Error("Wallet debit failed. No Bigisub request was sent.");
      }

      const now = new Date().toISOString();
      const { data: prepared, error: prepareError } = await supabaseAdmin.from("vtu_purchase_attempts")
        .update({ status: "pending", provider_message: "Submitting Bigisub data purchase.", updated_at: now })
        .eq("reference", purchaseRef).eq("status", "initiated").select("reference").maybeSingle();
      if (prepareError || !prepared) {
        await supabaseAdmin.from("vtu_purchase_attempts").update({ status: "uncertain", provider_message: "Wallet debited but provider submission could not be prepared; manual review required.", updated_at: new Date().toISOString() }).eq("reference", purchaseRef);
        throw new Error(`PENDING: Your wallet was debited but the provider request was not submitted. Contact support; reference: ${purchaseRef}`);
      }

      let requestSent = false;
      const refundBigisubData = async (reason: string) => {
        const { error: refundError } = await supabaseAdmin.rpc("wallet_post_to_account", {
          _wallet_type: "data",
          _user_id: context.userId,
          _category: "refund",
          _amount_kobo: amountKobo,
          _reference: `refund:${purchaseRef}`,
          _description: `Refund: Bigisub data purchase failed (${purchaseRef})`,
        });
        const posted = refundError ? null : await supabaseAdmin.from("wallet_transactions")
          .select("user_id,category,amount_kobo,wallet_type").eq("reference", `refund:${purchaseRef}`).maybeSingle();
        const verified = !refundError && !posted?.error && posted?.data?.user_id === context.userId &&
          posted?.data?.category === "refund" && posted?.data?.wallet_type === "data" && Number(posted?.data?.amount_kobo) === amountKobo;
        if (!verified) {
          await supabaseAdmin.from("vtu_purchase_attempts").update({
            status: "refund_failed", provider_message: reason.slice(0, 450), updated_at: new Date().toISOString(),
          }).eq("reference", purchaseRef);
          throw new Error(`Refund could not be verified. Contact support with reference ${purchaseRef}.`);
        }
        await supabaseAdmin.from("vtu_purchase_attempts").update({
          status: "refunded", provider_message: `${reason} Customer wallet refund verified.`.slice(0, 500),
          updated_at: new Date().toISOString(),
        }).eq("reference", purchaseRef);
      };

      try {
        requestSent = true;
        const response = await fetch("https://api.bigisub.ng/api/v2/vtu/data/purchase/", {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(25000),
          headers: {
            Authorization: `Token ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            network,
            plan,
            phone_number: phone,
            pin,
            ported_number: false,
          }),
        });
        const body = await response.json().catch(() => null) as {
          success?: boolean;
          data?: { transaction_id?: string; reference?: string; status?: string; message?: string };
          message?: string;
        } | null;
        const providerReference = body?.data?.transaction_id ?? body?.data?.reference ?? null;
        const providerMessage = body?.message ?? body?.data?.message ?? `Bigisub HTTP ${response.status}`;
        const updateAttempt = async (status: "successful" | "pending" | "uncertain", message: string) => {
          const { data: updated, error: updateError } = await supabaseAdmin.from("vtu_purchase_attempts").update({
            status,
            provider_reference: providerReference,
            provider_message: message.slice(0, 500),
            updated_at: new Date().toISOString(),
          }).eq("reference", purchaseRef).in("status", ["pending", "uncertain"]).select("reference").maybeSingle();
          if (updateError || !updated) {
            throw new Error("PENDING: Provider result received but could not be saved. Do not retry; contact support.");
          }
        };

        if (response.ok && body?.success === true && body.data?.status === "successful") {
          await updateAttempt("successful", providerMessage);
          return {
            success: true,
            status: "success" as const,
            reference: purchaseRef,
            providerReference,
            message: `${product.plan_name} was confirmed successful for ${phone}.`,
          };
        }
        if (body?.data?.status === "processing" || body?.data?.status === "pending") {
          await updateAttempt("pending", providerMessage);
          throw new Error(`PENDING: Bigisub is processing your data purchase. Do not retry. Reference: ${providerReference ?? purchaseRef}`);
        }
        if (body?.data?.status === "failed" || (!response.ok && response.status >= 400 && response.status < 500)) {
          await refundBigisubData(providerMessage);
          throw new Error(`REFUNDED: ${providerMessage}. Your wallet refund was verified. Reference: ${purchaseRef}`);
        }

        await updateAttempt("uncertain", providerMessage);
        throw new Error(`PENDING: Bigisub has not confirmed the final result. Do not retry. Reference: ${providerReference ?? purchaseRef}`);
      } catch (error) {
        if (error instanceof Error && (error.message.startsWith("PENDING:") || error.message.startsWith("REFUNDED:") || error.message.includes("Refund could not be verified"))) throw error;
        if (!requestSent) {
          await refundBigisubData("Bigisub request failed before submission");
          throw new Error(`REFUNDED: No provider request was sent. Wallet refund verified. Reference: ${purchaseRef}`);
        }
        await supabaseAdmin.from("vtu_purchase_attempts").update({
          status: "uncertain",
          provider_message: "The provider response was interrupted. Do not submit this purchase again.",
          updated_at: new Date().toISOString(),
        }).eq("reference", purchaseRef).in("status", ["pending", "uncertain"]);
        throw new Error(`PENDING: Bigisub's response could not be confirmed. Your wallet was not automatically refunded. Do not retry; reference: ${purchaseRef}`);
      }
    }

    if (process.env["AREWABUNDLE_DATA_PURCHASES_ENABLED"] !== "true") {
      throw new Error("Data purchases are completing a final live-delivery safety check. Your wallet has not been charged.");
    }
    if (!process.env["LOVABLE_API_KEY"] || !process.env["UDC_AREWABUNDLE_ACCOUNT_API_KEY"]) {
      throw new Error("Provider connection is unavailable. Your wallet has not been charged.");
    }

    const { data: rawStart, error: startError } = await (supabaseAdmin as any).rpc("vtu_begin_data_purchase", {
      _user_id: context.userId,
      _request_id: data.requestId,
      _product_id: data.productId,
      _phone: phone,
    });
    if (startError) {
      const detail = startError.message ?? "";
      if (detail.includes("Insufficient wallet balance")) {
        throw new Error("Insufficient wallet balance. No provider request was sent.");
      }
      if (detail.includes("not enabled")) {
        throw new Error("This data plan is not currently enabled. No provider request was sent.");
      }
      throw new Error("Purchase start could not be confirmed. No provider request was sent; check your wallet before trying again.");
    }
    const start = dataPurchaseStartSchema.parse(rawStart);
    const reference = start.reference;

    if (!start.should_send) {
      if (start.status === "successful") {
        return { success: true, status: "success" as const, reference, message: "This data purchase was already confirmed. It was not sent again." };
      }
      if (start.status === "refunded") {
        throw new Error(`REFUNDED: This request was already refunded and was not sent again. Reference: ${reference}`);
      }
      throw new Error(`PENDING: This purchase already exists and will not be sent again. Reference: ${reference}`);
    }
    if (!start.plan_name || !start.network_id || !start.data_plan_id || start.phone !== phone) {
      throw new Error(`PENDING: The debit was recorded, but verified plan details were incomplete. No provider request was sent. Reference: ${reference}`);
    }

    const settle = async (status: "success" | "fail", response: string) => {
      const { data: rawSettlement, error } = await (supabaseAdmin as any).rpc("arewabundle_apply_webhook", {
        _request_id: reference,
        _status: status,
        _response: response.slice(0, 500),
      });
      if (error) throw new Error("Provider result could not be safely reconciled.");
      const settlement = arewabundleSettlementSchema.parse(rawSettlement);
      if (!settlement.matched) throw new Error("Provider result did not match the saved purchase.");
      return settlement;
    };
    const markUncertain = async (message: string) => {
      await (supabaseAdmin as any).from("vtu_purchase_attempts")
        .update({ status: "uncertain", provider_message: message.slice(0, 500), updated_at: new Date().toISOString() })
        .eq("reference", reference)
        .in("status", ["debited", "pending", "uncertain"]);
    };

    let requestSent = false;
    try {
      const { authenticateArewabundle } = await import("./arewabundle-account.server");
      const account = await authenticateArewabundle();

      // Record intent before the external request. A reload or server interruption
      // therefore leaves a reviewable pending item instead of allowing a resend.
      const { data: pending, error: pendingError } = await (supabaseAdmin as any)
        .from("vtu_purchase_attempts")
        .update({ status: "pending", provider_message: "Provider request is being submitted.", updated_at: new Date().toISOString() })
        .eq("reference", reference)
        .eq("status", "debited")
        .select("reference")
        .maybeSingle();
      if (pendingError || !pending) throw new Error("The saved debit could not be prepared for provider submission.");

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
          network: start.network_id,
          phone,
          data_plan: start.data_plan_id,
          bypass: false,
          "request-id": reference,
        }),
      });
      const body = await response.json().catch(() => null) as
        | { status?: string; message?: string; response?: string }
        | null;
      const providerMessage = body?.message ?? body?.response ?? `Arewabundle HTTP ${response.status}`;

      if (response.ok && body?.status === "success") {
        const settlement = await settle("success", providerMessage);
        if (settlement.status === "successful") {
          return {
            success: true,
            status: "success" as const,
            reference,
            message: `${start.plan_name} delivery was confirmed for ${phone}.`,
          };
        }
        throw new Error(`PENDING: The provider result needs administrator review. Reference: ${reference}`);
      }

      if (body?.status === "fail") {
        const settlement = await settle("fail", providerMessage);
        if (settlement.status === "refunded") {
          throw new Error(`REFUNDED: ${providerMessage}. Your wallet refund was verified. Reference: ${reference}`);
        }
        throw new Error(`PENDING: The reported failure needs safe reconciliation. Reference: ${reference}`);
      }

      await markUncertain(`Undocumented provider response: ${providerMessage}`);
      throw new Error(`PENDING: Arewabundle has not given a final result. Do not retry. Reference: ${reference}`);
    } catch (error) {
      if (error instanceof Error && (error.message.startsWith("REFUNDED:") || error.message.startsWith("PENDING:"))) {
        throw error;
      }
      if (!requestSent) {
        try {
          const settlement = await settle("fail", "Provider authentication or submission preparation failed before the data request was sent.");
          if (settlement.status === "refunded") {
            throw new Error(`REFUNDED: No data request was sent and your wallet refund was verified. Reference: ${reference}`);
          }
          throw new Error(`PENDING: The pre-request reversal needs review. Reference: ${reference}`);
        } catch (settlementError) {
          if (settlementError instanceof Error && settlementError.message.startsWith("REFUNDED:")) throw settlementError;
          await markUncertain("Pre-request failure could not be reconciled automatically.");
          throw new Error(`PENDING: The transaction is locked for review. Do not retry. Reference: ${reference}`);
        }
      }
      await markUncertain(error instanceof Error ? error.message : "Provider response was interrupted.");
      throw new Error(`PENDING: The provider response is uncertain. Do not retry; use this reference for support: ${reference}`);
    }
  });
