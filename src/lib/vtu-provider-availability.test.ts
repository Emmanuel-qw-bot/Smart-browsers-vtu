import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), update: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
  return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from } }));
import { setProviderServiceAvailability } from "./vtu.functions";

type Handler = (input: unknown) => Promise<unknown>;
const invoke = (input: unknown) => (setProviderServiceAvailability as unknown as Handler)(input);

afterEach(() => { vi.clearAllMocks(); });

describe("Bigisub service availability", () => {
  it("rejects non-admin callers before accessing provider settings", async () => {
    await expect(invoke({
      data: { id: "provider-id", enabled: true, dataEnabled: true, airtimeEnabled: false },
      context: { userId: "customer", supabase: { rpc: vi.fn().mockResolvedValue({ data: false }) } },
    })).rejects.toThrow("Administrator permission required");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("enables the provider and data service only through the admin action", async () => {
    const update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    mocks.from.mockImplementation((table: string) => {
      if (table !== "vtu_providers") throw new Error("Unexpected table");
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "provider-id", adapter: "bigisub", connection_status: "authenticated", api_token_encrypted: "encrypted-token", transaction_pin_encrypted: "encrypted-pin" }, error: null }) }) }),
        update,
      };
    });
    await expect(invoke({
      data: { id: "provider-id", enabled: true, dataEnabled: true, airtimeEnabled: false },
      context: { userId: "admin", supabase: { rpc: vi.fn().mockResolvedValue({ data: true }) } },
    })).resolves.toEqual({ saved: true });
    expect(update).toHaveBeenCalledWith({ enabled: true, data_enabled: true, airtime_enabled: false });
  });

  it("requires a verified connection and both saved secrets before enabling Bigisub data", async () => {
    mocks.from.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {
        id: "provider-id", adapter: "bigisub", connection_status: "error",
        api_token_encrypted: "encrypted-token", transaction_pin_encrypted: "encrypted-pin",
      }, error: null }) }) }),
      update: vi.fn(),
    });
    await expect(invoke({
      data: { id: "provider-id", enabled: true, dataEnabled: true, airtimeEnabled: false },
      context: { userId: "admin", supabase: { rpc: vi.fn().mockResolvedValue({ data: true }) } },
    })).rejects.toThrow("Test the Bigisub connection");
  });

  it("cannot enable a service while the provider is disabled", async () => {
    await expect(invoke({
      data: { id: "provider-id", enabled: false, dataEnabled: true, airtimeEnabled: false },
      context: { userId: "admin", supabase: { rpc: vi.fn().mockResolvedValue({ data: true }) } },
    })).rejects.toThrow("A provider must be enabled");
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
