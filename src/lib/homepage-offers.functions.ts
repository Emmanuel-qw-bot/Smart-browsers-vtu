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
      db.from("data_campaigns")
        .select("id,is_active,network_name,plan_name,plan_size_mb,promo_price_kobo,normal_price_kobo,total_slots,claimed_slots,ends_at")
        .eq("is_active", true)
        .gt("ends_at", now)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    if (welcomeResult.error || dataResult.error) {
      // Keep the public homepage usable if campaign data is temporarily unavailable.
      return { welcome: null, dataCampaign: null };
    }

    const rawWelcome = welcomeResult.data;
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

    const rawData = (dataResult.data ?? []).find((campaign: any) =>
      Number(campaign.claimed_slots) < Number(campaign.total_slots),
    );
    const dataCampaign = rawData ? {
      id: rawData.id,
      networkName: rawData.network_name,
      planName: rawData.plan_name,
      planSizeMb: Number(rawData.plan_size_mb),
      promoPriceKobo: Number(rawData.promo_price_kobo),
      normalPriceKobo: Number(rawData.normal_price_kobo),
      totalSlots: Number(rawData.total_slots),
      claimedSlots: Number(rawData.claimed_slots),
      remainingSlots: Math.max(0, Number(rawData.total_slots) - Number(rawData.claimed_slots)),
      endsAt: rawData.ends_at,
    } : null;

    return { welcome, dataCampaign };
  });
