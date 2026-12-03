import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Flame, Clock, ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { trackVendorMarketEvent } from "@/lib/vendor-market-analytics";

type Campaign={campaign_id:string;campaign_title:string;campaign_type:string;discount_percent:number|null;promotional_price_kobo:number|null;ends_at:string;product_id:string;product_title:string;product_description:string;category:string;state:string;original_price_kobo:number;image_url:string|null;store_name:string;store_slug:string};
const money=(k:number)=> "₦"+(k/100).toLocaleString("en-NG",{maximumFractionDigits:2});
function salePrice(c:Campaign){return c.campaign_type==="percentage"?Math.round(c.original_price_kobo*(1-(Number(c.discount_percent||0)/100))):Number(c.promotional_price_kobo||c.original_price_kobo);}
export function ActiveMarketCampaigns(){
  const q=useQuery({queryKey:["active-market-campaigns"],queryFn:async()=>{const {data,error}=await supabase.rpc("get_active_market_campaigns");if(error)throw error;return (data??[]) as unknown as Campaign[];},staleTime:60000});
  const list=(q.data??[]).filter(c=>new Date(c.ends_at)>new Date());
  const cardNodes=useRef(new Map<string,HTMLAnchorElement>());
  useEffect(()=>{
    if(typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting||entry.intersectionRatio<0.25)continue;
        const node=entry.target as HTMLAnchorElement;
        const productId=node.dataset["productId"];
        const campaignId=node.dataset["campaignId"];
        if(productId&&campaignId)void trackVendorMarketEvent("campaign_view",productId,campaignId);
        observer.unobserve(node);
      }
    },{threshold:0.25});
    cardNodes.current.forEach(node=>observer.observe(node));
    return()=>observer.disconnect();
  },[q.data]);
  if(q.isLoading||q.isError||list.length===0)return null;
  return <section className="space-y-3">
    <div className="flex items-center gap-2"><Flame className="size-5 text-red-500"/><div><h2 className="font-display text-lg font-semibold">Limited-Time Deals</h2><p className="text-xs text-muted-foreground">Offers from sellers, available for a limited time</p></div></div>
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
      {list.map(c=>{
        const href="/?product="+encodeURIComponent(c.product_id)+"&campaign="+encodeURIComponent(c.campaign_id);
        return <a key={c.campaign_id} ref={node=>{if(node)cardNodes.current.set(c.campaign_id,node);else cardNodes.current.delete(c.campaign_id);}} data-product-id={c.product_id} data-campaign-id={c.campaign_id} href={href} onClick={async event=>{event.preventDefault();await Promise.allSettled([trackVendorMarketEvent("product_click",c.product_id,c.campaign_id),trackVendorMarketEvent("campaign_click",c.product_id,c.campaign_id)]);window.location.assign(href);}} className="min-w-[245px] max-w-[290px] flex-1 snap-start overflow-hidden rounded-2xl border border-red-200 bg-card shadow-sm">
          <div className="relative aspect-[5/3] bg-muted">{c.image_url?<img src={c.image_url} alt={c.product_title} loading="lazy" className="h-full w-full object-cover"/>:<div className="h-full"/>}<span className="absolute left-2 top-2 rounded-full bg-red-600 px-2.5 py-1 text-xs font-bold text-white">{c.campaign_type==="percentage"?Number(c.discount_percent)+"% OFF":"SALE"}</span></div>
          <div className="p-3"><p className="line-clamp-1 font-bold">{c.product_title}</p><div className="flex items-baseline gap-2"><strong className="text-lg text-red-600">{money(salePrice(c))}</strong><span className="text-xs text-muted-foreground line-through">{money(c.original_price_kobo)}</span></div><p className="mt-1 truncate text-xs text-muted-foreground">{c.store_name}</p><p className="mt-2 flex items-center gap-1 text-xs text-orange-600"><Clock className="size-3.5"/>Ends {new Date(c.ends_at).toLocaleDateString("en-NG")}</p><span className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white">Shop Deal <ArrowRight className="size-4"/></span></div>
        </a>;
      })}
    </div>
  </section>;
}
