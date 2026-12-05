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

/** Verifies the provider request and persists the administrator's own account before marking connected. */
export const testPaymentPointConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { adminDb, loadCreds, createVirtualAccount } = await import("./paymentpoint.server");
    const db = await adminDb();
    const now = new Date().toISOString();
    try {
      const { creds } = await loadCreds();
      if (!creds) throw new Error("PaymentPoint credentials are missing or could not be decrypted. Check the API key, secret, business ID, and server encryption key.");

      const { data: existing, error: existingError } = await db.from("customer_virtual_accounts")
        .select("account_number, account_name, bank_name").eq("user_id", context.userId).maybeSingle();
      if (existingError) throw new Error(`Could not check the administrator's saved account: ${existingError.message}`);

      // Do not create a second provider account when the admin already has one saved.
      if (existing?.account_number) {
        const { error: statusError } = await db.from("payment_gateway_settings")
          .update({ connection_status: "connected", last_checked_at: now, last_error: null }).eq("id", true);
        if (statusError) throw new Error(`Account exists, but connection status could not be saved: ${statusError.message}`);
        return { connected: true, accountNumber: existing.account_number };
      }

      const { data: p, error: profileError } = await db.from("profiles")
        .select("full_name, email, phone").eq("id", context.userId).single();
      if (profileError || !p) throw new Error(`Could not load administrator profile: ${profileError?.message ?? "profile not found"}`);
      if (!p.email || !p.phone || !p.full_name) {
        throw new Error("Complete your profile name, email, and phone number before connecting PaymentPoint.");
      }

      const va = await createVirtualAccount(creds, { email: p.email, name: p.full_name, phone: p.phone });
      const { error: insertError } = await db.from("customer_virtual_accounts").insert({
        user_id: context.userId,
        account_number: va.accountNumber,
        account_name: va.accountName,
        bank_name: va.bankName,
        bank_code: va.bankCode,
        provider_customer_id: va.customerId,
      });
      if (insertError) {
        const { data: saved } = await db.from("customer_virtual_accounts")
          .select("account_number").eq("user_id", context.userId).maybeSingle();
        if (!saved?.account_number) {
          throw new Error(`PaymentPoint returned account ${va.accountNumber}, but Smart Browsers could not save it: ${insertError.message}. Do not repeat the provider request until this account is reconciled.`);
        }
      }

      const { error: statusError } = await db.from("payment_gateway_settings")
        .update({ connection_status: "connected", last_checked_at: now, last_error: null }).eq("id", true);
      if (statusError) throw new Error(`Account ${va.accountNumber} was saved, but connection status could not be updated: ${statusError.message}`);
      return { connected: true, accountNumber: va.accountNumber };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "PaymentPoint connection failed.";
      await db.from("payment_gateway_settings")
        .update({ connection_status: "error", last_checked_at: now, last_error: msg.slice(0, 500) }).eq("id", true);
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

    const { data: existing, error: existingError } = await db.from("customer_virtual_accounts")
      .select("account_number").eq("user_id", context.userId).maybeSingle();
    if (existingError) throw new Error(`Could not check for an existing account: ${existingError.message}`);
    if (existing?.account_number) return { ok: true };

    const [{ enabled, creds }, { data: settings, error: settingsError }] = await Promise.all([
      loadCreds(),
      db.from("payment_gateway_settings").select("connection_status").eq("id", true).maybeSingle(),
    ]);
    if (settingsError) throw new Error(`Could not read PaymentPoint connection status: ${settingsError.message}`);
    if (!creds) throw new Error("PaymentPoint credentials are missing or could not be decrypted. Check the encryption key and saved API credentials.");
    if (settings?.connection_status !== "connected") {
      throw new Error(`PaymentPoint connection status is "${settings?.connection_status ?? "missing"}". Run Connect / Test in the admin dashboard first.`);
    }

    const { data: p, error: profileError } = await db.from("profiles")
      .select("full_name, email, phone, email_verified").eq("id", context.userId).single();
    if (profileError || !p) throw new Error(`Could not load your customer profile: ${profileError?.message ?? "profile not found"}`);
    if (!p.email_verified) throw new Error("Verify your email before getting a funding account.");
    if (!p.email || !p.phone || !p.full_name) {
      throw new Error("Your profile is missing a name, email, or phone number. Complete your profile before creating a virtual account.");
    }

    let va;
    try {
      va = await createVirtualAccount(creds, { email: p.email, name: p.full_name, phone: p.phone });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("PaymentPoint provider account creation failed:", message);
      throw new Error(`PaymentPoint account creation failed: ${message.slice(0, 240)}`);
    }

    const { error: insertError } = await db.from("customer_virtual_accounts").insert({
      user_id: context.userId,
      account_number: va.accountNumber,
      account_name: va.accountName,
      bank_name: va.bankName,
      bank_code: va.bankCode,
      provider_customer_id: va.customerId,
    });
    if (insertError) {
      // If a concurrent request already saved the account, return success.
      const { data: saved } = await db.from("customer_virtual_accounts")
        .select("account_number").eq("user_id", context.userId).maybeSingle();
      if (saved?.account_number) return { ok: true };
      console.error("PaymentPoint account was created but database save failed:", insertError.message);
      throw new Error(`PaymentPoint created account ${va.accountNumber}, but Smart Browsers could not save it: ${insertError.message}. Contact support before retrying to avoid creating a duplicate account.`);
    }
    return { ok: true };
  });
