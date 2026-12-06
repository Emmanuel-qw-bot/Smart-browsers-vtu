return !accountNumber && /Failed to create (?:dynamic )?reserved account for bank code 20946\./i.test(message);import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const key = () => {
  const raw = process.env["VTU_CREDENTIALS_ENCRYPTION_KEY"];
  if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) throw new Error("Credential encryption key is not configured.");
  return Buffer.from(raw, "hex");
};
export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return [iv.toString("hex"), c.getAuthTag().toString("hex"), enc.toString("hex")].join(":");
}
export function decryptSecret(value: string | null): string | null {
  if (!value) return null;
  const [iv, tag, enc] = value.split(":");
  if (!iv || !tag || !enc) throw new Error("Stored credential format is invalid.");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "hex"));
  d.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([d.update(Buffer.from(enc, "hex")), d.final()]).toString("utf8");
}

/** PaymentPoint signs the raw body with HMAC-SHA256 using the secret key. */
export function verifyPaymentPointSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature.trim().toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type PaymentPointCreds = { businessId: string; apiKey: string; apiSecret: string; bankCodes: string[] };

// Tables are new; generated types may lag behind the migration.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function adminDb(): Promise<any> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function loadCreds(): Promise<{ enabled: boolean; creds: PaymentPointCreds | null }> {
  const db = await adminDb();
  const { data, error } = await db.from("payment_gateway_settings")
    .select("enabled, business_id, api_key_encrypted, api_secret_encrypted, bank_codes").eq("id", true).maybeSingle();
  if (error || !data) throw new Error("PaymentPoint settings are unavailable. Run the migration first.");
  const apiKey = decryptSecret(data.api_key_encrypted);
  const apiSecret = decryptSecret(data.api_secret_encrypted);
  if (!data.business_id || !apiKey || !apiSecret) return { enabled: !!data.enabled, creds: null };
  return { enabled: !!data.enabled, creds: { businessId: data.business_id, apiKey, apiSecret, bankCodes: data.bank_codes ?? ["20946"] } };
}

export type VirtualAccount = { accountNumber: string; accountName: string; bankName: string; bankCode: string | null; customerId: string | null };
export type PaymentPointIdentityType = "bvn" | "nin";

export class PaymentPointAccountCreationError extends Error {
  readonly outcome: "failed" | "review_required";
  readonly providerCustomerId: string | null;

  constructor(
    message: string,
    outcome: "failed" | "review_required",
    providerCustomerId: string | null = null,
  ) {
    super(message);
    this.name = "PaymentPointAccountCreationError";
    this.outcome = outcome;
    this.providerCustomerId = providerCustomerId;
  }
}

/** Keyed fingerprint for duplicate checks. Raw BVN/NIN values are not persisted. */
export function fingerprintPaymentPointIdentity(identityType: PaymentPointIdentityType, rawIdentity: string): string {
  const digits = rawIdentity.replace(/\D/g, "");
  if (!/^\d{11}$/.test(digits)) throw new Error(`Enter a valid 11-digit ${identityType.toUpperCase()}.`);
  const fingerprintKey = createHmac("sha256", key())
    .update("SmartBrowsers:PaymentPoint:identity-fingerprint:v1")
    .digest();
  return createHmac("sha256", fingerprintKey)
    .update(`${identityType}:${digits}`)
    .digest("hex");
}
function to11Digits(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) return digits;
  if (digits.startsWith("234") && digits.length === 13) return "0" + digits.slice(3);
  if (digits.length === 10) return "0" + digits;
  return digits;
}

/** Only the provider's explicit no-account rejection is safe to retry automatically. */
export function isConfirmedPaymentPointRejection(message: string, accountNumber: string | null): boolean {
  return !accountNumber && /Failed to create (?:dynamic )?reserved account for bank code 20946\./i.test(message);
}

export async function createVirtualAccount(
  creds: PaymentPointCreds,
  customer: { email: string; name: string; phone: string },
  identity: { idType: PaymentPointIdentityType; idNumber: string },
): Promise<VirtualAccount & { amountNaira: 0; providerAccountId: string | null; accountType: "static" }> {
  const phoneNumber = to11Digits(customer.phone);
  if (!/^0\d{10}$/.test(phoneNumber)) {
    throw new PaymentPointAccountCreationError("Enter a valid Nigerian phone number in your profile.", "failed");
  }
  const idNumber = identity.idNumber.replace(/\D/g, "");
  if (!/^\d{11}$/.test(idNumber)) {
    throw new PaymentPointAccountCreationError(`Enter a valid 11-digit ${identity.idType.toUpperCase()}.`, "failed");
  }

  // Only PalmPay dynamic accounts are currently supported, as confirmed by PaymentPoint.
  const requestBody = {
    email: customer.email,
    name: customer.name,
    phoneNumber,
    bankCode: ["20946"],
    businessId: creds.businessId,
    idType: identity.idType,
    idNumber,
  };

  let res: Response;
  let body: Record<string, unknown>;
  try {
    res = await fetch("https://api.paymentpoint.co/api/v1/createVirtualAccount", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.apiSecret}`,
        "Content-Type": "application/json",
        "api-key": creds.apiKey,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(25000),
    });
    const parsed: unknown = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid response");
    body = parsed as Record<string, unknown>;
  } catch {
    // Never return/log the raw provider response, identifiers, or fetch error.
    throw new PaymentPointAccountCreationError("PaymentPoint did not confirm the account request. Contact support before retrying; do not transfer money yet.", "review_required");
  }

  const status = typeof body["status"] === "string" ? body["status"].toLowerCase() : null;
  type Candidate = { record: Record<string, unknown>; metadata: Record<string, unknown> };
  const candidates: Candidate[] = [];
  const collect = (value: unknown, inherited: Record<string, unknown> = {}, depth = 0) => {
    if (depth > 8) return;
    if (Array.isArray(value)) {
      for (const entry of value.slice(0, 100)) collect(entry, inherited, depth + 1);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    const metadata = { ...inherited };
    for (const field of ["bankCode", "bank_code", "accountType", "account_type"]) {
      if (record[field] !== undefined) {
        metadata[field] = record[field];
        const valid = field === "bankCode" || field === "bank_code" ? String(record[field]) === "20946"
          : String(record[field]).toLowerCase() === "static";
        if (!valid) metadata["conflict"] = true;
      }
    }
    candidates.push({ record, metadata });
    for (const field of ["data", "bankAccounts", "bank_accounts", "accounts"]) {
      if (record[field] !== undefined) collect(record[field], metadata, depth + 1);
    }
  };
  collect(body);
  const numberOf = (record: Record<string, unknown>) =>
    String(record["accountNumber"] ?? record["account_number"] ?? record["accountNo"] ?? record["account_no"] ?? "").trim();
  const accounts = candidates.filter(({ record }) => /^\d{10}$/.test(numberOf(record)));
  const account = accounts.find(({ metadata }) => {
    const code = metadata["bankCode"] ?? metadata["bank_code"];
    const type = metadata["accountType"] ?? metadata["account_type"];
    const amount = metadata["amount"];
    // Returned metadata is optional; conflicting metadata is never accepted.
    // Absent metadata is bound to this exclusive PalmPay/dynamic/amount request.
    return !metadata["conflict"] && (code === undefined || String(code) === "20946") &&
      (type === undefined || String(type).toLowerCase() === "static");
  });
  const dataValue = body["data"];
  const dataRecord = dataValue && typeof dataValue === "object" && !Array.isArray(dataValue)
    ? dataValue as Record<string, unknown> : undefined;
  const rawCustomer = body["customer"] ?? dataRecord?.["customer"];
  const customerRecord = rawCustomer && typeof rawCustomer === "object" ? rawCustomer as Record<string, unknown> : undefined;
  const rawCustomerId = customerRecord?.["customer_id"] ?? customerRecord?.["customerId"] ?? customerRecord?.["id"] ?? dataRecord?.["customer_id"] ?? body["customer_id"];
  const providerCustomerId = rawCustomerId ? String(rawCustomerId).slice(0, 160) : null;
  const errors = Array.isArray(body["errors"]) ? body["errors"] : [];
  const hasAnyAccountNumber = candidates.some(({ record }) => numberOf(record).length > 0);
  const explicitNoAccount = !hasAnyAccountNumber && errors.some((error: unknown) =>
    typeof error === "string" && isConfirmedPaymentPointRejection(error, null));
  const clearlyRejected = !hasAnyAccountNumber && (
    (res.ok && explicitNoAccount) ||
    ([400, 401, 403, 404, 422].includes(res.status) && status !== "success")
  );

  if (!res.ok || status !== "success" || !account || accounts.length !== 1 || errors.length > 0) {
    const summary = clearlyRejected
      ? explicitNoAccount
        ? "PaymentPoint confirmed: Failed to create dynamic reserved account for bank code 20946. No account number was returned. You can retry; if this repeats, ask PaymentPoint to check PalmPay account provisioning."
        : `PaymentPoint rejected the account request (HTTP ${res.status}). Check your profile and identity details, then retry; contact support if it repeats.`
      : "PaymentPoint did not confirm one usable PalmPay account. Contact support before retrying; do not transfer money yet.";
    throw new PaymentPointAccountCreationError(summary, clearlyRejected ? "failed" : "review_required", providerCustomerId);
  }

  const record = account.record;
  const accountName = record["accountName"] ?? record["account_name"];
  const bankName = record["bankName"] ?? record["bank_name"] ?? record["bank"];
  const reservedId = record["Reserved_Account_Id"] ?? record["reserved_account_id"] ?? record["provider_account_id"];
  return {
    accountNumber: numberOf(record),
    accountName: accountName ? String(accountName).trim() : customer.name,
    bankName: bankName ? String(bankName).trim() : "PalmPay",
    bankCode: "20946",
    customerId: providerCustomerId,
    amountNaira: 0,
    providerAccountId: reservedId ? String(reservedId) : null,
    accountType: "static",
  };
}
