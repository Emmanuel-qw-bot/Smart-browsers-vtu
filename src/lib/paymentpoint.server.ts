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
  return { enabled: !!data.enabled, creds: { businessId: data.business_id, apiKey, apiSecret, bankCodes: data.bank_codes ?? ["20867"] } };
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
  const bankCode = creds.bankCodes && creds.bankCodes.length > 0 ? creds.bankCodes : ["20867"];

  const res = await fetch("https://api.paymentpoint.co/api/v1/createVirtualAccount", {
    method: "POST",
    headers: { Authorization: `Bearer ${creds.apiSecret}`, "Content-Type": "application/json", "api-key": creds.apiKey },
    body: JSON.stringify({
      email: customer.email,
      name: customer.name,
      phoneNumber,
      bankCode,
      businessId: creds.businessId,
      accountType: "static",
    }),
  });

  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const data = body?.["data"] && typeof body["data"] === "object"
    ? body["data"] as Record<string, unknown>
    : null;
  const rawAccounts = body?.["bankAccounts"] ?? body?.["bank_accounts"] ?? body?.["accounts"] ?? data?.["bankAccounts"];
  const first = Array.isArray(rawAccounts)
    ? rawAccounts[0] as Record<string, unknown> | undefined
    : rawAccounts && typeof rawAccounts === "object"
      ? rawAccounts as Record<string, unknown>
      : undefined;

  const accountNumber = first?.["accountNumber"] ?? first?.["account_number"] ?? first?.["accountNo"] ?? body?.["accountNumber"] ?? body?.["account_number"];

  if (!res.ok || !accountNumber) {
    const msg = typeof body?.["message"] === "string" ? body["message"].slice(0, 160) : `HTTP ${res.status}`;
    throw new Error(`PaymentPoint refused the request: ${msg}`);
  }

  const rawCustomer = body?.["customer"] ?? data?.["customer"];
  const cust = rawCustomer && typeof rawCustomer === "object" ? rawCustomer as Record<string, unknown> : undefined;

  return {
    accountNumber: String(accountNumber),
    accountName: String(first?.["accountName"] ?? first?.["account_name"] ?? customer.name),
    bankName: String(first?.["bankName"] ?? first?.["bank_name"] ?? "PalmPay"),
    bankCode: first?.["bankCode"] || first?.["bank_code"] ? String(first["bankCode"] ?? first["bank_code"]) : "20867",
    customerId: cust?.["customer_id"] ? String(cust["customer_id"]) : null,
  };
}
