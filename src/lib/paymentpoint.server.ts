import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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
  return { enabled: !!data.enabled, creds: { businessId: data.business_id, apiKey, apiSecret, bankCodes: data.bank_codes ?? ["20897"] } };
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

export async function createVirtualAccount(
  creds: PaymentPointCreds,
  customer: { email: string; name: string; phone: string },
  identity: { idType: PaymentPointIdentityType; idNumber: string; amountNaira: number },
): Promise<VirtualAccount & { amountNaira: number; providerAccountId: string | null; accountType: "dynamic" }> {
  const phoneNumber = to11Digits(customer.phone);
  if (!/^0\d{10}$/.test(phoneNumber)) {
    throw new Error("PaymentPoint requires a valid 11-digit Nigerian phone number.");
  }
  const idNumber = identity.idNumber.replace(/\D/g, "");
  if (!/^\d{11}$/.test(idNumber)) {
    throw new Error(`Enter a valid 11-digit ${identity.idType.toUpperCase()}.`);
  }
  if (!Number.isSafeInteger(identity.amountNaira) || identity.amountNaira <= 0) {
    throw new Error("Enter a valid whole-naira funding amount.");
  }

  // Documented PaymentPoint OPay dynamic-account request.
  // Use the Business ID saved by the administrator, not the documentation sample ID.
  const bankCode = ["20897"];
  const requestBody = {
    email: customer.email,
    name: customer.name,
    phoneNumber,
    bankCode,
    businessId: creds.businessId,
    idType: identity.idType,
    idNumber,
    accountType: "dynamic",
    amount: identity.amountNaira,
  };

  const res = await fetch("https://api.paymentpoint.co/api/v1/createVirtualAccount", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.apiSecret}`,
      "Content-Type": "application/json",
      "api-key": creds.apiKey,
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(25000),
  });

  const rawResponse = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = rawResponse ? JSON.parse(rawResponse) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    throw new Error(`PaymentPoint returned a non-JSON response (HTTP ${res.status}).`);
  }

  const status = typeof body?.["status"] === "string" ? body["status"].toLowerCase() : null;
  const dataValue = body?.["data"];
  const candidates: Record<string, unknown>[] = [];
  const collect = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const entry of value) collect(entry);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    candidates.push(record);
    for (const keyName of ["bankAccounts", "bank_accounts", "accounts"]) {
      if (record[keyName] !== undefined) collect(record[keyName]);
    }
  };
  collect(body);
  collect(dataValue);

  const account = candidates.find((candidate) => {
    const number = candidate["accountNumber"] ?? candidate["account_number"] ?? candidate["accountNo"] ?? candidate["account_no"];
    const returnedBankCode = candidate["bankCode"] ?? candidate["bank_code"];
    const returnedType = candidate["accountType"] ?? candidate["account_type"];
    return !!number && String(number).trim().length >= 9 &&
      String(returnedBankCode ?? "") === "20897" &&
      String(returnedType ?? "").toLowerCase() === "dynamic" &&
      Number(candidate["amount"]) === identity.amountNaira;
  });

  const errors = body?.["errors"];
  const errorList = Array.isArray(errors) ? errors : [];
  const message = typeof body?.["message"] === "string" ? body["message"] : "";
  const rawCustomer = body?.["customer"] ??
    (dataValue && typeof dataValue === "object" ? (dataValue as Record<string, unknown>)["customer"] : undefined);
  const customerRecord = rawCustomer && typeof rawCustomer === "object" ? rawCustomer as Record<string, unknown> : undefined;
  const rawCustomerId = customerRecord?.["customer_id"] ??
    customerRecord?.["customerId"] ??
    customerRecord?.["id"];
  const providerCustomerId = rawCustomerId ? String(rawCustomerId).slice(0, 160) : null;

  if (!res.ok || status !== "success" || errorList.length > 0 || !account) {
    const details = errorList.length ? JSON.stringify(errorList) : "";
    const safeDetails = [message, details].filter(Boolean).join(" | ").replaceAll(idNumber, "[redacted]").slice(0, 320);
    const clearlyRejected = res.status >= 400 && res.status < 500 && status !== "success";
    const summary = res.ok && status === "success"
      ? "PaymentPoint accepted the customer request but did not return a usable OPay dynamic account. The request must be reviewed before retrying."
      : `PaymentPoint OPay dynamic-account request was not completed (HTTP ${res.status}${status ? `, status: ${status}` : ""}).`;
    throw new PaymentPointAccountCreationError(
      `${summary}${safeDetails ? ` Provider response: ${safeDetails}` : ""}`,
      clearlyRejected ? "failed" : "review_required",
      providerCustomerId,
    );
  }

  const accountNumber = String(account["accountNumber"] ?? account["account_number"] ?? account["accountNo"] ?? account["account_no"]).trim();
  const accountName = account["accountName"] ?? account["account_name"];
  const bankName = account["bankName"] ?? account["bank_name"] ?? account["bank"];
  const returnedCode = account["bankCode"] ?? account["bank_code"];
  const reservedId = account["Reserved_Account_Id"] ?? account["reserved_account_id"];

  return {
    accountNumber,
    accountName: accountName ? String(accountName).trim() : customer.name,
    bankName: bankName ? String(bankName).trim() : "OPay",
    bankCode: returnedCode ? String(returnedCode) : "20897",
    customerId: customerRecord?.["customer_id"] ? String(customerRecord["customer_id"]) : null,
    amountNaira: identity.amountNaira,
    providerAccountId: reservedId ? String(reservedId) : null,
    accountType: "dynamic",
  };
}
