import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: vi.fn(), rpc: vi.fn() } }));

import { getAdminDataLockSettings, getCustomerDataLockStatus } from "./datalock.functions";
import { updateAirtimeCashRequest } from "./airtime-cash.functions";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type Handler = (input: unknown) => Promise<Record<string, unknown>>;
const invoke = (fn: unknown, input: unknown) => (fn as Handler)(input);

describe("security boundaries", () => {
  it("denies full DataLock settings to a non-admin", async () => {
    await expect(invoke(getAdminDataLockSettings, { context: { userId: "customer", supabase: { rpc: vi.fn().mockResolvedValue({ data: false, error: null }) } } })).rejects.toThrow("Admin access required");
  });

  it("reads customer DataLock options through the safe function, not the full table", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { enabled: true, premium_upgrade_price_kobo: 300000 }, error: null });
    const from = vi.fn().mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { account_tier: "starter" }, error: null }) }) }) });
    vi.mocked(supabaseAdmin.from).mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { datalock_enabled: true }, error: null }) }) }) } as never);
    const result = await invoke(getCustomerDataLockStatus, { context: { userId: "customer", supabase: { rpc, from } } });
    expect(rpc).toHaveBeenCalledWith("get_customer_datalock_settings");
    expect(from).toHaveBeenCalledWith("profiles");
    expect(from).not.toHaveBeenCalledWith("datalock_vault_settings");
    expect(result).not.toHaveProperty("admin_notes");
  });

  it("rejects an inflated payout before any wallet credit", async () => {
    vi.mocked(supabaseAdmin.rpc).mockClear();
    vi.mocked(supabaseAdmin.from).mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: "request", status: "airtime_received", amount_naira: 1000, fee_percent: 20, payout_naira: 999999, payout_method: "wallet" }, error: null }) }) }) } as never);
    await expect(invoke(updateAirtimeCashRequest, { data: { id: "request", action: "complete" }, context: { userId: "admin", supabase: { rpc: vi.fn().mockResolvedValue({ data: true, error: null }) } } })).rejects.toThrow("Payout does not match");
    expect(supabaseAdmin.rpc).not.toHaveBeenCalled();
  });
});