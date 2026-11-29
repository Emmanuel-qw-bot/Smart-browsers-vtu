import { supabase } from "@/integrations/supabase/client";

export type VendorMarketEvent = "campaign_view" | "campaign_click" | "product_click" | "whatsapp_click";

export function trackVendorMarketEvent(event: VendorMarketEvent, productId: string, campaignId?: string | null): Promise<void> {
  if (event === "campaign_view") {
    try {
      const key = `sbr-market-view:${event}:${campaignId ?? productId}:${new Date().toISOString().slice(0,10)}`;
      if (sessionStorage.getItem(key)) return Promise.resolve();
      sessionStorage.setItem(key, "1");
    } catch {
      // If session storage is unavailable, still record the aggregate event.
    }
  }
  return supabase.rpc("record_vendor_market_event" as any, {
    _event_type: event,
    _product_id: productId,
    _campaign_id: campaignId ?? null,
  }).then(({ error }) => {
    if (error) console.warn("Mini Shop analytics event was not recorded.", error.message);
  });
}
