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

/** Keyed fingerprint: lets Smart Browsers enforce uniqueness without retaining the raw BVN/NIN. */
export function fingerprintPaymentPointIdentity(identityType: PaymentPointIdentityType, rawIdentity: string): string {
  const digits = rawIdentity.replace(/\\D/g, "");
  if (!/^\\d{11}$/.test(digits)) throw new Error(`Enter a valid 11-digit ${identityType.toUpperCase()}.`);
  const derivedKey = createHmac("sha256", key()).update("smartbrowsers/paymentpoint/identity-fingerprint/v1").digest();
  return createHmac("sha256", derivedKey).update(`${identityType}:${digits}`).digest("hex");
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
): Promise<VirtualAccount> {
  const phoneNumber = to11Digits(customer.phone);
  if (phoneNumber.length !== 11) throw new Error("PaymentPoint requires a valid 11-digit Nigerian phone number.");
  const idNumber = identity.idNumber.replace(/\D/g, "");
  if (!/^\d{11}$/.test(idNumber)) throw new Error(\`Enter a valid 11-digit \${identity.idType.toUpperCase()}.\`);
  if (!Number.isSafeInteger(identity.amountNaira) || identity.amountNaira <= 0) {
    throw new Error("Enter a valid whole-naira funding amount.");
  }

  // PaymentPoint support confirmed OPay dynamic accounts as the currently available option.
  // Dynamic account creation is amount-specific; PalmPay reserved accounts are not requested.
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
      Authorization: \`Bearer \${creds.apiSecret}\`,
      "Content-Type": "application/json",
      "api-key": creds.apiKey,
    },
    body: JSON.stringify(requestBody),
  });

  const rawResponse = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = rawResponse ? JSON.parse(rawResponse) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    const preview = rawResponse.replace(/\s+/g, " ").slice(0, 220);
    throw new Error(\`PaymentPoint returned a non-JSON response (HTTP \${res.status}): \${preview || "empty response"}\`);
  }

  const dataValue = body?.["data"];
  const candidates: Record<string, unknown>[] = [];
  const addCandidate = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) addCandidate(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    candidates.push(record);
    for (const keyName of ["bankAccounts", "bank_accounts", "accounts"]) {
      if (record[keyName] !== undefined) addCandidate(record[keyName]);
    }
  };
  addCandidate(body);
  addCandidate(dataValue);

  const first = candidates.find((candidate) => {
    const number = candidate["accountNumber"] ?? candidate["account_number"] ?? candidate["accountNo"] ?? candidate["account_no"];
    if (!number || String(number).trim().length < 9) return false;
    const code = candidate["bankCode"] ?? candidate["bank_code"];
    return !code || String(code) === "20897";
  });
  const numberValue = first?.["accountNumber"] ?? first?.["account_number"] ?? first?.["accountNo"] ?? first?.["account_no"];
  const accountNumber = numberValue === undefined ? undefined : String(numberValue).trim();
  const status = typeof body?.["status"] === "string" ? body["status"].toLowerCase() : null;
  const errors = body?.["errors"] === undefined ? "" : JSON.stringify(body["errors"]);
  const message = typeof body?.["message"] === "string" ? body["message"] : "";
  if (!res.ok || status === "fail" || status === "failed" || !accountNumber || (Array.isArray(body?.["errors"]) && (body?.["errors"] as unknown[]).length > 0)) {
    const detail = [message, errors].filter(Boolean).join(" | ").slice(0, 320);
    throw new Error(\`PaymentPoint OPay dynamic account request failed (HTTP \${res.status}\${status ? \`, status: \${status}\` : ""})\${detail ? \`: \${detail}\` : ": no OPay account number returned"}\`);
  }

  const rawCustomer = body?.["customer"] ??
    (dataValue && typeof dataValue === "object" ? (dataValue as Record<string, unknown>)["customer"] : undefined);
  const customerRecord = rawCustomer && typeof rawCustomer === "object" ? rawCustomer as Record<string, unknown> : undefined;
  const accountName = first?.["accountName"] ?? first?.["account_name"];
  const bankName = first?.["bankName"] ?? first?.["bank_name"] ?? first?.["bank"];
  const returnedBankCode = first?.["bankCode"] ?? first?.["bank_code"];
  return {
    accountNumber,
    accountName: accountName ? String(accountName).trim() : customer.name,
    bankName: bankName ? String(bankName).trim() : "OPay",
    bankCode: returnedBankCode ? String(returnedBankCode) : "20897",
    customerId: customerRecord?.["customer_id"] ? String(customerRecord["customer_id"]) : null,
  };
}
