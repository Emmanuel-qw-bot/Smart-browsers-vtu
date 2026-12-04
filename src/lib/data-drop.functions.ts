import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getDataDropFundingQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: quote, error } = await (context.supabase as any).rpc("data_drop_funding_quote", { _campaign_id: data.campaignId });
    if (error) throw new Error(error.message || "Could not calculate Data Drop funding.");
    return quote as {
      campaign_id: string; network: string; per_claim_mb: number; max_claims: number;
      unit_price_kobo: number; total_charge_kobo: number; plan_name: string; message: string;
    };
  });

export const fundDataDrop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ campaignId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc("data_drop_fund_campaign", {
      _campaign_id: data.campaignId,
      _creator_id: context.userId,
    });
    if (error) throw new Error(error.message || "Data Drop funding failed.");
    return result as {
      success: boolean; already_funded: boolean; reference: string;
      total_charge_kobo: number; unit_price_kobo?: number; status: string; message: string;
    };
  });
