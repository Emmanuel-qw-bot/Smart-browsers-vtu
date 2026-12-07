// These are synthetic contract fixtures, not claimed live provider responses.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { createVirtualAccount, fingerprintPaymentPointIdentity, isConfirmedPaymentPointRejection, verifyPaymentPointSignature } from "./paymentpoint.server";

const creds = { businessId: "test-business", apiKey: "test-api-key", apiSecret: "test-secret", bankCodes: ["20946"] };
const customer = { email: "test@example.test", name: "Test Customer", phone: "+2348012345678" };
const identity = { idType: "nin" as const, idNumber: "00000000000" };
const account = { account_number: "0123456789", account_name: "Test Customer", bank_name: "PalmPay" };
const fetchMock = vi.fn();
const reply = (body: object, status = 201) => fetchMock.mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });
const sentBody = () => JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;

beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("PalmPay permanent account request", () => {
  it("sends PalmPay with a normalized 11-digit phone and no identity when KYC is omitted", async () => {
    reply({ status: "success", bankAccounts: [account] });
    await createVirtualAccount(creds, customer);
    expect(fetchMock).toHaveBeenCalledWith("https://api.paymentpoint.co/api/v1/createVirtualAccount", expect.objectContaining({
      method: "POST",
      headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json", "api-key": "test-api-key" },
      body: JSON.stringify({ email: "test@example.test", name: "Test Customer", phoneNumber: "08012345678", bankCode: ["20946"], businessId: "test-business" }),
    }));
  });
  it("sends the customer's identity only when they provide it", async () => {
    reply({ status: "success", bankAccounts: [account] });
    await createVirtualAccount(creds, customer, identity);
    expect(sentBody()).toMatchObject({ idType: "nin", idNumber: "00000000000" });
  });
  it("sends no amount, account type or identity fields for a permanent account", async () => {
    reply({ status: "success", bankAccounts: [account] });
    await createVirtualAccount(creds, customer);
    expect(sentBody()).not.toHaveProperty("amount");
    expect(sentBody()).not.toHaveProperty("accountType");
    expect(sentBody()).not.toHaveProperty("idType");
    expect(sentBody()).not.toHaveProperty("idNumber");
  });
  it("resolves a permanent account with bank name, bank code and zero amount", async () => {
    reply({ status: "success", customer: { customer_id: "test-customer" }, bankAccounts: [account], errors: [] });
    await expect(createVirtualAccount(creds, customer, identity)).resolves.toMatchObject({
      accountNumber: "0123456789", customerId: "test-customer", bankName: "PalmPay",
      bankCode: "20946", accountType: "static", amountNaira: 0,
    });
  });
  it("names the bank PalmPay when the provider omits it", async () => {
    reply({ status: "success", bankAccounts: [{ account_number: "0123456789", account_name: "Test Customer" }] });
    await expect(createVirtualAccount(creds, customer)).resolves.toMatchObject({ bankName: "PalmPay" });
  });
  it("accepts nested account metadata", async () => {
    reply({ status: "success", data: { accountType: "static", bankCode: "20946", accounts: [account] } });
    await expect(createVirtualAccount(creds, customer)).resolves.toMatchObject({ accountNumber: "0123456789" });
  });
  it.each([{ bankCode: "20897" }, { accountType: "dynamic" }])("holds conflicting returned metadata %j", async (metadata) => {
    reply({ status: "success", bankAccounts: [{ ...account, ...metadata }] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("allows retry after explicit no-account rejection even with HTTP 201 success", async () => {
    reply({ status: "success", bankAccounts: [], errors: ["Failed to create reserved account for bank code 20946."] });
    await expect(createVirtualAccount(creds, customer)).rejects.toMatchObject({ outcome: "failed", requiresKyc: true });
  });
  it("holds a missing account with no definitive rejection", async () => {
    reply({ status: "success", bankAccounts: [] });
    await expect(createVirtualAccount(creds, customer)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("never releases a returned account just because a failure string is present", async () => {
    reply({ status: "success", bankAccounts: [account], errors: ["Failed to create reserved account for bank code 20946."] });
    await expect(createVirtualAccount(creds, customer)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("holds multiple accounts instead of choosing an arbitrary number", async () => {
    reply({ status: "success", bankAccounts: [account, { ...account, account_number: "0987654321" }] });
    await expect(createVirtualAccount(creds, customer)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("keeps timeouts uncertain and does not expose request identifiers or secrets", async () => {
    fetchMock.mockRejectedValue(new Error("test-secret 00000000000"));
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.not.toThrow("00000000000");
  });
  it("rejects invalid identity before sending anything", async () => {
    await expect(createVirtualAccount(creds, customer, { ...identity, idNumber: "123" })).rejects.toMatchObject({ outcome: "failed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("retry and payment protection", () => {
  it("releases only explicit no-account rejections, never an existing number or timeout", () => {
    const refusal = "Failed to create reserved account for bank code 20946.";
    expect(isConfirmedPaymentPointRejection(refusal, null)).toBe(true);
    expect(isConfirmedPaymentPointRejection(refusal, "0123456789")).toBe(false);
    expect(isConfirmedPaymentPointRejection("Timed out", null)).toBe(false);
  });
  it("uses keyed identity fingerprints without retaining raw identifiers", () => {
    vi.stubEnv("VTU_CREDENTIALS_ENCRYPTION_KEY", "a".repeat(64));
    const value = fingerprintPaymentPointIdentity("nin", "00000000000");
    expect(value).toMatch(/^[a-f0-9]{64}$/);
    expect(value).not.toBe(fingerprintPaymentPointIdentity("bvn", "00000000000"));
  });
  it("accepts only the signature for the exact raw payment body", () => {
    const body = '{"transaction_id":"test-transaction","amount_paid":5000}';
    const signature = createHmac("sha256", "test-secret").update(body).digest("hex");
    expect(verifyPaymentPointSignature(body, signature, "test-secret")).toBe(true);
    expect(verifyPaymentPointSignature(body + " ", signature, "test-secret")).toBe(false);
    expect(verifyPaymentPointSignature(body, null, "test-secret")).toBe(false);
  });
});
