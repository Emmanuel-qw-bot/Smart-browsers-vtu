import { afterEach, describe, expect, it, vi } from "vitest";
import { readArewabundleAccount } from "./arewabundle-account";
import { authenticateArewabundle } from "./arewabundle-account.server";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Arewabundle account authentication", () => {
  it("accepts the verified account shape and preserves zero balance", () => {
    expect(readArewabundleAccount({ AccessToken: "test-token", balance: "0.00", username: "private" }))
      .toEqual({ accessToken: "test-token", balanceNaira: 0 });
  });
  it("parses comma-formatted balances returned by Arewabundle", () => {
    expect(readArewabundleAccount({ AccessToken: "test-token", balance: "5,100.00" }).balanceNaira).toBe(5100);
    expect(readArewabundleAccount({ AccessToken: "test-token", balance: " 1,234,567.89 " }).balanceNaira).toBe(1234567.89);
    expect(readArewabundleAccount({ AccessToken: "test-token", balance: 5100 }).balanceNaira).toBe(5100);
  });
  it("never treats a missing balance as a zero balance", () => {
    expect(readArewabundleAccount({ AccessToken: "test-token" }).balanceNaira).toBeNull();
    expect(readArewabundleAccount({ AccessToken: "test-token", balance: "" }).balanceNaira).toBeNull();
  });
  it("does not authenticate from HTTP success or blank tokens alone", () => {
    expect(() => readArewabundleAccount({ status: "success", balance: "100" })).toThrow("valid access token");
    expect(() => readArewabundleAccount({ AccessToken: "   " })).toThrow("valid access token");
  });
  it("checks only the account endpoint with Worker-compatible redirect handling", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    vi.stubEnv("UDC_AREWABUNDLE_ACCOUNT_API_KEY", "test-connection");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ AccessToken: "test-token", balance: "385.50" })));
    vi.stubGlobal("fetch", fetchMock);
    expect((await authenticateArewabundle()).balanceNaira).toBe(385.5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("https://connector-gateway.lovable.dev/udc_arewabundle_account/api/user", expect.objectContaining({ method: "POST", redirect: "manual" }));
  });
  it("does not forward secret-bearing error bodies", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    vi.stubEnv("UDC_AREWABUNDLE_ACCOUNT_API_KEY", "test-connection");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"AccessToken":"private-error-token"}', { status: 401 })));
    await expect(authenticateArewabundle()).rejects.toThrow("authentication failed (HTTP 401)");
  });
});