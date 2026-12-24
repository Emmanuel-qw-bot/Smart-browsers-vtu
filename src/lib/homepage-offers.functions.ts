import { createServerFn } from "@tanstack/react-start";

// Public homepage offer data only. Provider credentials, customer details and
// purchase operations are deliberately excluded from this unauthenticated response.
export const getPublicHomepageOffers = createServerFn({ method: "GET" })
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const now = new Date().toISOString();

    const [welcomeResult, dataResult] = await Promise.all([
      db.from("welcome_airtime_campaigns")
        .select("id,is_active,total_slots,claimed_slots,airtime_amount_kobo,created_at")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      // Read the campaign row as stored, then apply visibility rules in JS.
      // This avoids silently losing the homepage card when PostgREST rejects
      // an optional column selection or timestamp filter.
      db.from("data_campaigns")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    if (welcomeResult.error) console.error("[homepage offers] Welcome campaign query failed:", welcomeResult.error.message);
    if (dataResult.error) console.error("[homepage offers] Data campaign query failed:", dataResult.error.message);

    const rawWelcome = welcomeResult.error ? null : welcomeResult.data;
    const welcomeRemaining = rawWelcome
      ? Math.max(0, Number(rawWelcome.total_slots) - Number(rawWelcome.claimed_slots))
      : 0;
    const welcome = rawWelcome && welcomeRemaining > 0
      ? {
          amountKobo: Number(rawWelcome.airtime_amount_kobo),
          totalSlots: Number(rawWelcome.total_slots),
          claimedSlots: Number(rawWelcome.claimed_slots),
          remainingSlots: welcomeRemaining,
        }
      : null;

    const eligibleDataCampaigns = (dataResult.error ? [] : (dataResult.data ?? [])).filter((campaign: any) =>
      campaign.ends_at &&
      new Date(campaign.ends_at).getTime() > Date.now() &&
      Number(campaign.claimed_slots) < Number(campaign.total_slots),
    );
    const rawData = eligibleDataCampaigns[0] ?? null;
    const networkNames = [...new Set(eligibleDataCampaigns.map((campaign: any) => String(campaign.network_name)))];
    const dataCampaign = rawData ? {
      id: rawData.id,
      networkName: rawData.network_name,
      networkNames,
      planName: rawData.plan_name,
      planSizeMb: Number(rawData.plan_size_mb),
      promoPriceKobo: Number(rawData.promo_price_kobo),
      normalPriceKobo: Number(rawData.normal_price_kobo),
      totalSlots: Number(rawData.total_slots),
      claimedSlots: Number(rawData.claimed_slots),
      remainingSlots: Math.max(0, Number(rawData.total_slots) - Number(rawData.claimed_slots)),
      soldOut: Number(rawData.claimed_slots) >= Number(rawData.total_slots),
      endsAt: rawData.ends_at,
    } : null;

    return { welcome, dataCampaign, dataCampaignStatus: dataResult.error ? "error" as const : dataCampaign ? "active" as const : "none" as const };
  });
