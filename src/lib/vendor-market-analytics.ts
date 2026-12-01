import { supabase } from "@/integrations/supabase/client";

export type VendorMarketEvent = "campaign_view" | "campaign_click" | "product_click" | "whatsapp_click";

export async function trackVendorMarketEvent(event: VendorMarketEvent, productId: string, campaignId?: string | null): Promise<void> {
  let viewKey: string | null = null;
  if (event === "campaign_view") {
    try {
      viewKey = `sbr-market-view:${event}:${campaignId ?? productId}:${new Date().toISOString().slice(0,10)}`;
      if (sessionStorage.getItem(viewKey)) return Promise.resolve();
      sessionStorage.setItem(viewKey, "pending");
    } catch {
      viewKey = null;
      // If session storage is unavailable, still record the aggregate event.
    }
  }
  return supabase.rpc("record_vendor_market_event" as any, {
    _event_type: event,
    _product_id: productId,
    _campaign_id: campaignId ?? null,
  }).then(({ error, data }) => {
    if (error || data === false) {
      if (viewKey) { try { sessionStorage.removeItem(viewKey); } catch {} }
      if (error) console.warn("Mini Shop analytics event was not recorded.", error.message);
      return;
    }
    if (viewKey) { try { sessionStorage.setItem(viewKey, "1"); } catch {} }
  });
}
