import { createServerFn } from "@tanstack/react-start";

// Public homepage offer data only. Data campaigns are shown inside the customer
// dashboard, not as a Data Promo banner on the public landing page.
export const getPublicHomepageOffers = createServerFn({ method: "GET" })
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    const { data, error } = await db.from("welcome_airtime_campaigns")
      .select("id,is_active,total_slots,claimed_slots,airtime_amount_kobo,created_at")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("[homepage offers] Welcome campaign query failed:", error.message);
      return { welcome: null };
    }

    const remainingSlots = data
      ? Math.max(0, Number(data.total_slots) - Number(data.claimed_slots))
      : 0;

    return {
      welcome: data && remainingSlots > 0
        ? {
            amountKobo: Number(data.airtime_amount_kobo),
            totalSlots: Number(data.total_slots),
            claimedSlots: Number(data.claimed_slots),
            remainingSlots,
          }
        : null,
    };
  });
