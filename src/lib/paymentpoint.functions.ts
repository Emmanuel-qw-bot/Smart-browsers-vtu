import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(context: { supabase: { rpc: (...a: never[]) => unknown }; userId: string }) {
  const { data, error } = (await (context.supabase.rpc as unknown as (n: string, a: object) => Promise<{ data: unknown; error: unknown }>)("has_role", { _user_id: context.userId, _role: "admin" }));
  if (error || !data) throw new Error("Administrator permission required.");
}

export const getPaymentPointAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { adminDb } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { data, error } = await db.from("payment_gateway_settings")
      .select("enabled, business_id, api_key_encrypted, api_secret_encrypted, connection_status, last_checked_at, last_error").eq("id", true).maybeSingle();
    if (error || !data) return { ready: false as const };
    const deposits = await db.from("payment_gateway_deposits").select("provider_transaction_id, account_number, amount_paid_kobo, credited_kobo, status, created_at").order("created_at", { ascending: false }).limit(20);
    return {
      ready: true as const, enabled: !!data.enabled, businessId: (data.business_id as string | null) ?? "",
      hasApiKey: !!data.api_key_encrypted, hasApiSecret: !!data.api_secret_encrypted,
      status: data.connection_status as string, lastCheckedAt: data.last_checked_at as string | null, lastError: data.last_error as string | null,
      deposits: (deposits.data ?? []) as Array<{ provider_transaction_id: string; account_number: string; amount_paid_kobo: number; credited_kobo: number; status: string; created_at: string }>,
    };
  });

export const savePaymentPointSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    businessId: z.string().trim().min(4).max(100),
    apiKey: z.string().trim().max(500).optional(),
    apiSecret: z.string().trim().max(1000).optional(),
    enabled: z.boolean(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { adminDb, encryptSecret } = await import("./paymentpoint.server");
    const update: Record<string, unknown> = { business_id: data.businessId, enabled: data.enabled, updated_at: new Date().toISOString(), updated_by: context.userId };
    if (data.apiKey) update["api_key_encrypted"] = encryptSecret(data.apiKey);
    if (data.apiSecret) update["api_secret_encrypted"] = encryptSecret(data.apiSecret);
    if (data.apiKey || data.apiSecret) update["connection_status"] = "saved";
    const db = await adminDb();
    const { error } = await db.from("payment_gateway_settings").update(update).eq("id", true);
    if (error) throw new Error("Could not save PaymentPoint settings.");
    return { ok: true };
  });

/** Connects by creating (or reusing) the admin's own funding account — proves all three keys work. */
export const testPaymentPointConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { adminDb, loadCreds, createVirtualAccount } = await import("./paymentpoint.server");
    const db = await adminDb();
    const now = new Date().toISOString();
    const { creds } = await loadCreds();
    if (!creds) throw new Error("Enter Business ID, API Key and Secret Key first.");
    const existing = await db.from("customer_virtual_accounts").select("account_number").eq("user_id", context.userId).maybeSingle();
    if (existing.data) {
      await db.from("payment_gateway_settings").update({ connection_status: "connected", last_checked_at: now, last_error: null }).eq("id", true);
      return { connected: true };
    }
    const { data: p } = await db.from("profiles").select("full_name, email, phone").eq("id", context.userId).single();
    try {
      const va = await createVirtualAccount(creds, { email: p.email, name: p.full_name, phone: p.phone });
      await db.from("customer_virtual_accounts").insert({ user_id: context.userId, account_number: va.accountNumber, account_name: va.accountName, bank_name: va.bankName, bank_code: va.bankCode, provider_customer_id: va.customerId });
      await db.from("payment_gateway_settings").update({ connection_status: "connected", last_checked_at: now, last_error: null }).eq("id", true);
      return { connected: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Connection failed";
      await db.from("payment_gateway_settings").update({ connection_status: "error", last_checked_at: now, last_error: msg }).eq("id", true);
      throw new Error(msg);
    }
  });

export const getMyFundingAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDb, loadCreds } = await import("./paymentpoint.server");
    const db = await adminDb();
    const [{ enabled, creds }, { data: settings }, { data: va, error: accountError }] = await Promise.all([
      loadCreds(),
      db.from("payment_gateway_settings").select("connection_status").eq("id", true).maybeSingle(),
      db.from("customer_virtual_accounts")
        .select("account_number, account_name, bank_name")
        .eq("user_id", context.userId)
        .maybeSingle(),
    ]);
    if (accountError) throw new Error("Could not load your saved bank account.");
    // A successful admin connection test permits account provisioning. The separate
    // enabled flag controls whether incoming transfers are credited automatically.
    const live = !!creds && settings?.connection_status === "connected";
    return {
      live,
      enabled,
      hasCredentials: !!creds,
      account: va ? {
        accountNumber: va.account_number as string,
        accountName: va.account_name as string,
        bankName: va.bank_name as string,
      } : null,
    };
  });

export const createMyFundingAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDb, loadCreds, createVirtualAccount } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { creds } = await loadCreds();
    const { data: settings } = await db.from("payment_gateway_settings")
      .select("connection_status").eq("id", true).maybeSingle();
    if (!creds || settings?.connection_status !== "connected") {
      throw new Error("PaymentPoint must pass Connect / Test before customer accounts can be created.");
    }
    const existing = await db.from("customer_virtual_accounts").select("account_number").eq("user_id", context.userId).maybeSingle();
    if (existing.data) return { ok: true };
    const { data: p } = await db.from("profiles").select("full_name, email, phone, email_verified").eq("id", context.userId).single();
    if (!p?.email_verified) throw new Error("Verify your email before getting a funding account.");
    try {
      const va = await createVirtualAccount(creds, { email: p.email, name: p.full_name, phone: p.phone });
      const { error } = await db.from("customer_virtual_accounts").insert({ user_id: context.userId, account_number: va.accountNumber, account_name: va.accountName, bank_name: va.bankName, bank_code: va.bankCode, provider_customer_id: va.customerId });
      if (error && error.code !== "23505") throw new Error("Could not save your funding account.");
      return { ok: true };
    } catch (e) {
      console.error("PaymentPoint account creation failed", e instanceof Error ? e.message : e);
      throw new Error("Could not create your funding account right now. Please try again later.");
    }
  });
