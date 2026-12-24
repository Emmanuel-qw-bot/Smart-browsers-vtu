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
    const deposits = await db.from("payment_gateway_deposits").select("provider_transaction_id, account_number, amount_paid_kobo, credited_kobo, status, selected_wallet_type, created_at").order("created_at", { ascending: false }).limit(20);
    const accountRequests = await db.from("paymentpoint_dynamic_accounts")
      .select("id, user_id, provider_customer_id, account_number, amount_kobo, status, last_error, created_at")
      .in("status", ["review_required", "failed"])
      .order("created_at", { ascending: false })
      .limit(20);
    return {
      ready: true as const, enabled: !!data.enabled, businessId: (data.business_id as string | null) ?? "",
      hasApiKey: !!data.api_key_encrypted, hasApiSecret: !!data.api_secret_encrypted,
      status: data.connection_status as string, lastCheckedAt: data.last_checked_at as string | null, lastError: data.last_error as string | null,
      deposits: (deposits.data ?? []) as Array<{ provider_transaction_id: string; account_number: string; amount_paid_kobo: number; credited_kobo: number; status: string; selected_wallet_type: string | null; created_at: string }>,
      accountRequests: (accountRequests.data ?? []) as Array<{ id: string; user_id: string; provider_customer_id: string | null; account_number: string | null; amount_kobo: number; status: string; last_error: string | null; created_at: string }>,
    };
  });

export const releaseReviewedPaymentPointAccountRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    accountRequestId: z.string().uuid(),
    providerConfirmedNoAccount: z.literal(true),
  }).parse(input))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { adminDb } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { data: request, error } = await db.from("paymentpoint_dynamic_accounts")
      .select("id, status, last_error")
      .eq("id", data.accountRequestId)
      .single();
    if (error || !request) throw new Error("PalmPay account request was not found.");
    if (request.status !== "review_required") {
      throw new Error("Only requests awaiting review can be released.");
    }

    const now = new Date().toISOString();
    const note = `Admin confirmed with PaymentPoint that no PalmPay account was provisioned; request released for retry at ${now}.`;
    const { error: updateError } = await db.from("paymentpoint_dynamic_accounts")
      .update({
        status: "failed",
        last_error: [request.last_error, note].filter(Boolean).join("\n").slice(0, 700),
        updated_at: now,
      })
      .eq("id", data.accountRequestId)
      .eq("status", "review_required");
    if (updateError) throw new Error("Could not release the reviewed PalmPay request.");
    return { ok: true, message: "Request released. The customer can try again." };
  });

export const retryHeldPaymentPointDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ transactionId: z.string().min(3).max(160) }).parse(input))
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { adminDb } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { data: deposit, error: depositError } = await db.from("payment_gateway_deposits")
      .select("provider_transaction_id, account_number, amount_paid_kobo, credited_kobo, status")
      .eq("provider", "paymentpoint")
      .eq("provider_transaction_id", data.transactionId)
      .single();
    if (depositError || !deposit) throw new Error("PaymentPoint deposit record was not found.");
    if (deposit.status === "credited") return { credited: true, message: "This deposit has already been credited." };
    if (deposit.status !== "held") throw new Error(`Only held deposits can be retried. Current status: ${deposit.status}.`);

    const { data: result, error: retryError } = await db.rpc("credit_paymentpoint_deposit", {
      _transaction_id: deposit.provider_transaction_id,
      _account_number: deposit.account_number,
      _amount_paid_kobo: Number(deposit.amount_paid_kobo),
      _credited_kobo: Number(deposit.credited_kobo),
    });
    if (retryError) throw new Error(`Held deposit retry failed: ${retryError.message}`);
    const outcome = result as { credited?: boolean; awaiting_allocation?: boolean; reason?: string } | null;
    if (outcome?.awaiting_allocation) {
      return { credited: false, awaitingAllocation: true, message: "Payment verified. The customer can now choose which wallet receives it." };
    }
    if (!outcome?.credited) {
      throw new Error(`Deposit remains held${outcome?.reason ? `: ${outcome.reason}` : ". Check funding settings and account/amount matching."}`);
    }
    return { credited: true, message: "Held deposit successfully credited to the customer wallet." };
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

/** Checks that encrypted credentials can be loaded; it does not create a test customer/account. */
export const testPaymentPointConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { adminDb, loadCreds } = await import("./paymentpoint.server");
    const db = await adminDb();
    const now = new Date().toISOString();
    try {
      const { creds } = await loadCreds();
      if (!creds) throw new Error("PaymentPoint credentials are missing or could not be decrypted. Check the Business ID, API key, Secret Key and server encryption key.");
      const { error } = await db.from("payment_gateway_settings")
        .update({ connection_status: "credentials_ready", last_checked_at: now, last_error: null })
        .eq("id", true);
      if (error) throw new Error(`Credentials loaded, but the status could not be saved: ${error.message}`);
      return {
        connected: true,
        message: "PaymentPoint credentials are ready. The first customer PalmPay account request will verify live account creation.",
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : "PaymentPoint credential check failed.";
      await db.from("payment_gateway_settings")
        .update({ connection_status: "error", last_checked_at: now, last_error: message.slice(0, 500) })
        .eq("id", true);
      throw new Error(message);
    }
  });

export const getMyFundingAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDb, loadCreds, isConfirmedPaymentPointRejection } = await import("./paymentpoint.server");
    const db = await adminDb();
    const [{ enabled, creds }, { data: dynamicAccount, error: dynamicError }] = await Promise.all([
      loadCreds(),
      db.from("paymentpoint_dynamic_accounts")
        .select("id, account_number, account_name, bank_name, bank_code, amount_kobo, provider_account_id, status, created_at, last_error")
        .eq("user_id", context.userId)
        .in("status", ["creating", "issued", "paid", "review_required", "failed"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (dynamicError) throw new Error("Could not load your PalmPay funding account.");
    type FundingAccount = {
      id: string; accountNumber: string | null; accountName: string | null;
      bankName: string; bankCode: string; amountKobo: number;
      providerAccountId: string | null; status: string; createdAt: string;
      lastError?: string | null; accountType: "dynamic" | "static";
    };
    let account: FundingAccount | null = dynamicAccount ? {
      id: dynamicAccount.id as string,
      accountNumber: dynamicAccount.account_number as string | null,
      accountName: dynamicAccount.account_name as string | null,
      bankName: dynamicAccount.bank_name as string,
      bankCode: dynamicAccount.bank_code as string,
      amountKobo: Number(dynamicAccount.amount_kobo),
      providerAccountId: dynamicAccount.provider_account_id as string | null,
      status: dynamicAccount.status as string,
      createdAt: dynamicAccount.created_at as string,
      accountType: Number(dynamicAccount.amount_kobo) === 0 ? "static" as const : "dynamic" as const,
    } : null;

    // Preserve read access to any legacy permanent account created before this PalmPay flow.
    if (!account) {
      const { data: legacy, error: legacyError } = await db.from("customer_virtual_accounts")
        .select("account_number, account_name, bank_name, bank_code, created_at")
        .eq("user_id", context.userId).maybeSingle();
      if (legacyError) throw new Error("Could not load your saved virtual account.");
      if (legacy) account = {
        id: "legacy",
        accountNumber: legacy.account_number as string,
        accountName: legacy.account_name as string,
        bankName: legacy.bank_name as string,
        bankCode: String(legacy.bank_code ?? ""),
        amountKobo: 0,
        providerAccountId: null,
        status: "issued",
        createdAt: legacy.created_at as string,
        accountType: "static" as const,
      };
    }

    return {
      live: !!creds,
      enabled,
      hasCredentials: !!creds,
      retryAllowed: dynamicAccount?.status === "review_required" &&
        isConfirmedPaymentPointRejection(String(dynamicAccount.last_error ?? ""), dynamicAccount.account_number),
      account,
    };
  });

export const createMyFundingAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    idType: z.enum(["bvn", "nin"]).optional(),
    idNumber: z.string().regex(/^\d{11}$/, "Enter a valid 11-digit BVN or NIN.").optional(),
    identityConsent: z.boolean().optional(),
  }).refine((value) => (!!value.idType === !!value.idNumber), "Provide both identity type and number, or neither.").parse(input ?? {}))
  .handler(async ({ context, data }) => {
    const {
      adminDb, loadCreds, createVirtualAccount, fingerprintPaymentPointIdentity, isConfirmedPaymentPointRejection,
    } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { creds, enabled } = await loadCreds();
    if (!creds) throw new Error("PaymentPoint credentials are not ready. Please contact Smart Browsers support.");
    if (!enabled) throw new Error("Bank transfer funding is currently disabled. Please contact Smart Browsers support.");

    const { data: profile, error: profileError } = await db.from("profiles")
      .select("full_name, email, phone, email_verified")
      .eq("id", context.userId).single();
    if (profileError || !profile) {
      throw new Error(`Could not load your customer profile: ${profileError?.message ?? "profile not found"}`);
    }
    if (!profile.email_verified) throw new Error("Verify your email before generating a funding account.");
    if (!profile.email || !profile.phone || !profile.full_name) {
      throw new Error("Your profile needs a name, email and phone number before generating a funding account.");
    }

    // Only one unpaid/in-progress PalmPay dynamic account is allowed per customer.
    const { data: openAccount, error: openError } = await db.from("paymentpoint_dynamic_accounts")
      .select("id, status, account_number, last_error")
      .eq("user_id", context.userId)
      .in("status", ["creating", "issued", "review_required"])
      .maybeSingle();
    if (openError) throw new Error("Could not check your existing PalmPay funding request.");
    const retryableRejection = openAccount?.status === "review_required" &&
      isConfirmedPaymentPointRejection(String(openAccount.last_error ?? ""), openAccount.account_number);
    if (retryableRejection) {
      const { data: released, error: releaseError } = await db.from("paymentpoint_dynamic_accounts")
        .update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("id", openAccount.id).eq("user_id", context.userId)
        .eq("status", "review_required").is("account_number", null)
        .select("id").maybeSingle();
      if (releaseError || !released) throw new Error("Could not release the rejected request. Refresh your Wallet page and try again.");
    }
    if (openAccount && !retryableRejection) {
      if (openAccount.status === "issued") {
        throw new Error("You already have an unpaid PalmPay account. Use your existing permanent account to fund your wallet.");
      }
      if (openAccount.status === "review_required") {
        throw new Error("Your previous PalmPay request needs reconciliation. Contact Smart Browsers support before creating another account.");
      }
      throw new Error("Your previous PalmPay request is still processing. Refresh your Wallet page shortly.");
    }

    let identityId: string | null = null;
    const hasKyc = !!(data.idType && data.idNumber);
    if (hasKyc) {
      if (!data.identityConsent) throw new Error("Authorize PaymentPoint to verify your own BVN/NIN.");
      const fingerprint = fingerprintPaymentPointIdentity(data.idType!, data.idNumber!);
      const { data: matchingIdentity, error: identityLookupError } = await db.from("paymentpoint_customer_identities")
        .select("id, user_id")
        .eq("identity_type", data.idType)
        .eq("identity_fingerprint", fingerprint)
        .maybeSingle();
      if (identityLookupError) throw new Error("Could not check whether this identity has already been used.");
      if (matchingIdentity && matchingIdentity.user_id !== context.userId) {
        throw new Error(`This ${data.idType!.toUpperCase()} is already linked to another Smart Browsers account.`);
      }

      const { data: userIdentity, error: userIdentityError } = await db.from("paymentpoint_customer_identities")
        .select("id, identity_fingerprint")
        .eq("user_id", context.userId)
        .eq("identity_type", data.idType)
        .maybeSingle();
      if (userIdentityError) throw new Error("Could not check your saved identity.");
      if (userIdentity && userIdentity.identity_fingerprint !== fingerprint) {
        const { data: priorRequests, error: priorRequestsError } = await db.from("paymentpoint_dynamic_accounts")
          .select("id, status")
          .eq("identity_id", userIdentity.id);
        if (priorRequestsError) throw new Error("Could not check the previous identity verification request.");
        if ((priorRequests ?? []).some((row: { status: string }) => row.status !== "failed")) {
          throw new Error(`A different ${data.idType!.toUpperCase()} is already linked to your account. Contact support if you need to correct it.`);
        }
        const { error: replaceIdentityError } = await db.from("paymentpoint_customer_identities")
          .update({ identity_fingerprint: fingerprint, identity_consent_at: new Date().toISOString(), privacy_notice_version: "paymentpoint-palmpay-kyc-v1" })
          .eq("id", userIdentity.id);
        if (replaceIdentityError) throw new Error("This identifier cannot be linked. It may already belong to another Smart Browsers account.");
      }

      identityId = userIdentity?.id as string | undefined ?? null;
      if (!identityId) {
        const { data: insertedIdentity, error: insertIdentityError } = await db.from("paymentpoint_customer_identities")
          .insert({ user_id: context.userId, identity_type: data.idType, identity_fingerprint: fingerprint })
          .select("id").single();
        if (insertIdentityError || !insertedIdentity) {
          const { data: conflict } = await db.from("paymentpoint_customer_identities")
            .select("id, user_id")
            .eq("identity_type", data.idType)
            .eq("identity_fingerprint", fingerprint)
            .maybeSingle();
          if (conflict?.user_id !== context.userId) throw new Error(`This ${data.idType!.toUpperCase()} is already linked to another Smart Browsers account.`);
          identityId = conflict.id as string;
        } else identityId = insertedIdentity.id as string;
      }
      const { error: consentError } = await db.from("paymentpoint_customer_identities")
        .update({ identity_consent_at: new Date().toISOString(), privacy_notice_version: "paymentpoint-palmpay-kyc-v1" })
        .eq("id", identityId);
      if (consentError) throw new Error("Could not record your identity-processing acknowledgement.");
    }

    const { data: accountRequest, error: requestError } = await db.from("paymentpoint_dynamic_accounts")
      .insert({
        user_id: context.userId,
        identity_id: identityId,
        amount_kobo: 0,
        status: "creating",
      })
      .select("id").single();
    if (requestError || !accountRequest) {
      const { data: active } = await db.from("paymentpoint_dynamic_accounts")
        .select("id, status")
        .eq("user_id", context.userId)
        .in("status", ["creating", "issued", "review_required"])
        .maybeSingle();
      if (active) throw new Error("A funding request is already open. Refresh your Wallet page to view it.");
      throw new Error(`Could not reserve your PalmPay funding request: ${requestError?.message ?? "database error"}`);
    }

    let virtualAccount;
    try {
      virtualAccount = await createVirtualAccount(
        creds,
        { email: profile.email, name: profile.full_name, phone: profile.phone },
        hasKyc ? { idType: data.idType!, idNumber: data.idNumber! } : undefined,
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "PaymentPoint could not complete the account request.";
      const providerError = e instanceof Error && e.name === "PaymentPointAccountCreationError"
        ? e as Error & { outcome?: "failed" | "review_required"; providerCustomerId?: string | null; diagnostic?: string | null; requiresKyc?: boolean }
        : null;
      const finalStatus = providerError?.outcome === "failed" ? "failed" : "review_required";
      const adminDiagnostic = providerError?.diagnostic ?? `Account creation error: ${message}`;
      const requestUpdate: Record<string, unknown> = {
        status: finalStatus,
        last_error: adminDiagnostic.slice(0, 4000),
        updated_at: new Date().toISOString(),
      };
      if (providerError?.providerCustomerId) {
        requestUpdate["provider_customer_id"] = providerError.providerCustomerId;
      }
      const { error: updateError } = await db.from("paymentpoint_dynamic_accounts")
        .update(requestUpdate)
        .eq("id", accountRequest.id)
        .eq("status", "creating");

      if (updateError) throw new Error("Could not save the account-request outcome. Contact support before retrying; do not transfer money yet.");

      await db.from("payment_gateway_settings")
        .update({
          connection_status: finalStatus === "review_required" ? "account_review_required" : "credentials_ready",
          last_checked_at: new Date().toISOString(),
          last_error: adminDiagnostic.slice(0, 4000),
        })
        .eq("id", true);

      if (!hasKyc && providerError?.requiresKyc) {
        throw new Error("KYC_REQUIRED: Verification is needed. Please use your own BVN or NIN only if you meet PaymentPoint's eligibility requirements.");
      }
      throw new Error("Failed to create virtual account details. Please try again shortly or contact support.");
    }

    const { data: saved, error: saveError } = await db.from("paymentpoint_dynamic_accounts")
      .update({
        account_number: virtualAccount.accountNumber,
        account_name: virtualAccount.accountName,
        bank_name: virtualAccount.bankName,
        bank_code: virtualAccount.bankCode,
        provider_customer_id: virtualAccount.customerId,
        provider_account_id: virtualAccount.providerAccountId,
        status: "issued",
        updated_at: new Date().toISOString(),
      })
      .eq("id", accountRequest.id)
      .eq("status", "creating")
      .select("id").maybeSingle();
    if (saveError || !saved) {
      await db.from("paymentpoint_dynamic_accounts")
        .update({ status: "review_required", updated_at: new Date().toISOString() })
        .eq("id", accountRequest.id);
      throw new Error("PaymentPoint returned an PalmPay account, but Smart Browsers could not confirm that it was saved. Contact support before requesting another account.");
    }

    await db.from("payment_gateway_settings")
      .update({
        connection_status: "connected",
        last_checked_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", true);

    return { ok: true };
  });


export const getMyPendingWalletAllocations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDb } = await import("./paymentpoint.server");
    const db = await adminDb();
    const { data, error } = await db.from("payment_gateway_deposits")
      .select("provider_transaction_id,amount_paid_kobo,credited_kobo,created_at")
      .eq("provider", "paymentpoint")
      .eq("user_id", context.userId)
      .eq("status", "awaiting_allocation")
      .order("created_at", { ascending: true })
      .limit(10);
    if (error) throw new Error("Could not load your confirmed deposits awaiting wallet choice.");
    return data ?? [];
  });

export const allocateMyPendingWalletDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    transactionId: z.string().min(3).max(160),
    walletType: z.enum(["airtime", "data"]),
  }).parse(input))
  .handler(async ({ context, data }) => {
    const { data: result, error } = await (context.supabase as any).rpc("allocate_paymentpoint_deposit", {
      _transaction_id: data.transactionId,
      _wallet_type: data.walletType,
    });
    if (error || result?.success !== true) {
      throw new Error(error?.message ?? "Your deposit could not be allocated. Please try again.");
    }
    return { success: true, alreadyAllocated: !!result.already_allocated };
  });
