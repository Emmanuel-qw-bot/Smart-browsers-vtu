// These are synthetic contract fixtures, not claimed live provider responses.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { createVirtualAccount, fingerprintPaymentPointIdentity, isConfirmedPaymentPointRejection, verifyPaymentPointSignature } from "./paymentpoint.server";

const creds = { businessId: "test-business", apiKey: "test-api-key", apiSecret: "test-secret", bankCodes: ["20946"] };
const customer = { email: "test@example.test", name: "Test Customer", phone: "+2348012345678" };
const identity = { idType: "nin" as const, idNumber: "00000000000", amountNaira: 5000 };
const account = { account_number: "0123456789", account_name: "Test Customer", bank_name: "OPay" };
const fetchMock = vi.fn();
const reply = (body: object, status = 201) => fetchMock.mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });

beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("OPay dynamic account request", () => {
  it("sends OPay, dynamic type, normalized 11-digit phone, own identity and exact amount", async () => {
    reply({ status: "success", bankAccounts: [account] });
    await createVirtualAccount(creds, customer, identity);
    expect(fetchMock).toHaveBeenCalledWith("https://api.paymentpoint.co/api/v1/createVirtualAccount", expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer test-secret", "Content-Type": "application/json", "api-key": "test-api-key" }, body: JSON.stringify({ email: "test@example.test", name: "Test Customer", phoneNumber: "08012345678", bankCode: ["20897"], businessId: "test-business", idType: "nin", idNumber: "00000000000", accountType: "dynamic", amount: 5000 }) }));
  });
  it("accepts an account without redundant bank/type/amount fields and preserves leading zero", async () => {
    reply({ status: "success", customer: { customer_id: "test-customer" }, bankAccounts: [account], errors: [] });
    await expect(createVirtualAccount(creds, customer, identity)).resolves.toMatchObject({ accountNumber: "0123456789", customerId: "test-customer", amountNaira: 5000, bankCode: "20897", accountType: "dynamic" });
  });
  it("accepts nested account metadata", async () => {
    reply({ status: "success", data: { accountType: "dynamic", bankCode: "20897", amount: 5000, accounts: [account] } });
    await expect(createVirtualAccount(creds, customer, identity)).resolves.toMatchObject({ accountNumber: "0123456789" });
  });
  it.each([{ bankCode: "20946" }, { accountType: "static" }, { amount: 1000 }])("holds conflicting returned metadata %j", async (metadata) => {
    reply({ status: "success", bankAccounts: [{ ...account, ...metadata }] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("allows retry after explicit no-account rejection even with HTTP 201 success", async () => {
    reply({ status: "success", bankAccounts: [], errors: ["Failed to create dynamic reserved account for bank code 20897."] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "failed" });
  });
  it("holds a missing account with no definitive rejection", async () => {
    reply({ status: "success", bankAccounts: [] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("does not let child metadata hide a conflicting parent amount", async () => {
    reply({ status: "success", data: { amount: 1000, accounts: [{ ...account, amount: 5000 }] } });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("never releases a returned account just because a failure string is present", async () => {
    reply({ status: "success", bankAccounts: [account], errors: ["Failed to create dynamic reserved account for bank code 20897."] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("holds multiple accounts instead of choosing an arbitrary number", async () => {
    reply({ status: "success", bankAccounts: [account, { ...account, account_number: "0987654321" }] });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
  });
  it("keeps timeouts uncertain and does not expose request identifiers or secrets", async () => {
    fetchMock.mockRejectedValue(new Error("test-secret 00000000000"));
    await expect(createVirtualAccount(creds, customer, identity)).rejects.toMatchObject({ outcome: "review_required" });
    await expect(createVirtualAccount(creds, customer, identity)).rejects.not.toThrow("00000000000");
  });
  it("does not invent a provider minimum from the documentation's example amount", async () => {
    reply({ status: "success", bankAccounts: [account] });
    await expect(createVirtualAccount(creds, customer, { ...identity, amountNaira: 100 })).resolves.toMatchObject({ amountNaira: 100 });
  });
  it("rejects invalid identity before sending anything", async () => {
    await expect(createVirtualAccount(creds, customer, { ...identity, idNumber: "123" })).rejects.toMatchObject({ outcome: "failed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("retry and payment protection", () => {
  it("releases only explicit no-account rejections, never an existing number or timeout", () => {
    const refusal = "Failed to create dynamic reserved account for bank code 20897.";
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
