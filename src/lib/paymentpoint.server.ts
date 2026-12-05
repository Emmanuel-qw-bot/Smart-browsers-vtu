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
  return { enabled: !!data.enabled, creds: { businessId: data.business_id, apiKey, apiSecret, bankCodes: data.bank_codes ?? ["20946"] } };
}

export type VirtualAccount = { accountNumber: string; accountName: string; bankName: string; bankCode: string | null; customerId: string | null };

function to11Digits(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) return digits;
  if (digits.startsWith("234") && digits.length === 13) return "0" + digits.slice(3);
  if (digits.length === 10) return "0" + digits;
  return digits;
}

export async function createVirtualAccount(creds: PaymentPointCreds, customer: { email: string; name: string; phone: string }): Promise<VirtualAccount> {
  const phoneNumber = to11Digits(customer.phone);
  if (phoneNumber.length !== 11) {
    throw new Error("PaymentPoint requires a valid 11-digit Nigerian phone number.");
  }
  const bankCode = creds.bankCodes && creds.bankCodes.length > 0 ? creds.bankCodes : ["20946"];

  // The PaymentPoint standard/reserved-account sample uses these five fields.
  // The documentation shows accountType + amount for dynamic OPay accounts only.
  // Do not send accountType: "static" here; it is not part of the standard request body.
  const requestBody = {
    email: customer.email,
    name: customer.name,
    phoneNumber,
    bankCode,
    businessId: creds.businessId,
  };

  const res = await fetch("https://api.paymentpoint.co/api/v1/createVirtualAccount", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.apiSecret}`,
      "Content-Type": "application/json",
      "api-key": creds.apiKey,
    },
    body: JSON.stringify(requestBody),
  });

  const rawResponse = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = rawResponse ? JSON.parse(rawResponse) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    const preview = rawResponse.replace(/\s+/g, " ").slice(0, 220);
    throw new Error(`PaymentPoint returned a non-JSON response (HTTP ${res.status}): ${preview || "empty response"}`);
  }

  // PaymentPoint's documented response places account records in root.bankAccounts.
  // Some account responses wrap the same array inside data, so support both forms.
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
    for (const key of ["bankAccounts", "bank_accounts", "accounts"]) {
      if (record[key] !== undefined) addCandidate(record[key]);
    }
  };
  addCandidate(body);
  addCandidate(dataValue);

  const requestedCodes = new Set(bankCode.map((code) => String(code)));
  const accountCandidates = candidates.filter((candidate) => {
    const hasNumber = candidate["accountNumber"] ?? candidate["account_number"] ??
      candidate["accountNo"] ?? candidate["account_no"];
    if (!hasNumber || String(hasNumber).trim().length < 9) return false;
    const returnedCode = candidate["bankCode"] ?? candidate["bank_code"];
    return !returnedCode || requestedCodes.has(String(returnedCode));
  });

  const first = accountCandidates[0];
  const accountNumberValue = first?.["accountNumber"] ?? first?.["account_number"] ??
    first?.["accountNo"] ?? first?.["account_no"];
  const accountNumber = accountNumberValue === undefined ? undefined : String(accountNumberValue).trim();

  const responseStatus = typeof body?.["status"] === "string"
    ? body["status"].toLowerCase()
    : null;
  if (!res.ok || responseStatus === "fail" || responseStatus === "failed" || !accountNumber) {
    const message = typeof body?.["message"] === "string" ? body["message"] : "";
    const errors = body?.["errors"] === undefined ? "" : JSON.stringify(body["errors"]);
    const detail = [message, errors].filter(Boolean).join(" | ").slice(0, 320);
    throw new Error(`PaymentPoint account request failed (HTTP ${res.status}${responseStatus ? `, status: ${responseStatus}` : ""})${detail ? `: ${detail}` : ": no account number was returned in bankAccounts"}`);
  }

  const rawCustomer = body?.["customer"] ??
    (dataValue && typeof dataValue === "object" ? (dataValue as Record<string, unknown>)["customer"] : undefined);
  const customerRecord = rawCustomer && typeof rawCustomer === "object"
    ? rawCustomer as Record<string, unknown>
    : undefined;

  const accountName = first?.["accountName"] ?? first?.["account_name"];
  const bankName = first?.["bankName"] ?? first?.["bank_name"] ?? first?.["bank"];
  const returnedBankCode = first?.["bankCode"] ?? first?.["bank_code"];

  return {
    accountNumber,
    accountName: accountName ? String(accountName).trim() : customer.name,
    bankName: bankName ? String(bankName).trim() : "PalmPay",
    bankCode: returnedBankCode ? String(returnedBankCode) : (bankCode[0] ?? "20946"),
    customerId: customerRecord?.["customer_id"] ? String(customerRecord["customer_id"]) : null,
  };
}
