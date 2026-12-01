import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
  return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { getProviderControl, testProviderConnection } from "./vtu.functions";

type Handler = (input: unknown) => Promise<unknown>;
const invoke = (fn: unknown, input: unknown) => (fn as Handler)(input);
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("admin provider connection boundary", () => {
  it("denies account status and balance to customers before making provider calls", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const context = { userId: "customer", supabase: { rpc: vi.fn().mockResolvedValue({ data: false }) } };
    await expect(invoke(getProviderControl, { context })).rejects.toThrow("Administrator permission required");
    await expect(invoke(testProviderConnection, { context, data: { id: "provider" } })).rejects.toThrow("Administrator permission required");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("persists authentication without enabling purchases or exposing the access token", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    vi.stubEnv("UDC_AREWABUNDLE_ACCOUNT_API_KEY", "test-connection");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ AccessToken: "private-test-token", balance: "0.00" }))));
    const update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const from = vi.fn().mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { adapter: "arewabundle", enabled: false, data_enabled: false } }) }) }), update });
    const result = await invoke(testProviderConnection, { data: { id: "provider" }, context: { userId: "admin", supabase: { rpc: vi.fn().mockResolvedValue({ data: true }), from } } });
    expect(result).toEqual({ ok: true, message: "Arewabundle connected. Provider wallet balance: ₦0.00." });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ connection_status: "authenticated", last_error: null }));
    const saved = update.mock.calls[0]?.[0];
    expect(saved).toBeDefined();
    expect(saved).not.toHaveProperty("enabled");
    expect(saved).not.toHaveProperty("data_enabled");
    expect(saved).not.toHaveProperty("airtime_enabled");
    expect(JSON.stringify({ result, saved })).not.toContain("private-test-token");
  });
});