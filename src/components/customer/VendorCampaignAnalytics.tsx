import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, MousePointerClick, MessageCircle, Megaphone, ShoppingBag, Eye } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type AnalyticsData = {
  days:number;
  campaigns:{campaign_id:string;campaign_title:string;product_title:string;campaign_views:number;campaign_clicks:number;campaign_whatsapp_clicks:number;product_clicks:number;whatsapp_clicks:number;product_views:number;orders:number;order_value_kobo:number;ends_at:string;is_active:boolean}[];
  products:{product_id:string;product_title:string;views:number;clicks:number;whatsapp_clicks:number}[];
};
const money=(k:number)=> "₦"+(k/100).toLocaleString("en-NG",{maximumFractionDigits:2});

export function VendorCampaignAnalytics({storeId}:{storeId:string}) {
  const [days,setDays]=useState(30);
  const query=useQuery({
    queryKey:["vendor-campaign-analytics",storeId,days],
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("get_vendor_campaign_analytics" as any,{_store_id:storeId,_days:days});
      if(error)throw error;
      return data as unknown as AnalyticsData;
    },
    enabled:!!storeId,
  });
  const campaigns=query.data?.campaigns??[];
  const products=query.data?.products??[];
  const totalViews=products.reduce((sum,p)=>sum+Number(p.views||0),0);
  const totalClicks=products.reduce((sum,p)=>sum+Number(p.clicks||0),0);
  const totalWhatsApp=products.reduce((sum,p)=>sum+Number(p.whatsapp_clicks||0),0);
  const totalOrders=campaigns.reduce((sum,c)=>sum+Number(c.orders||0),0);
  const totalOrderValue=campaigns.reduce((sum,c)=>sum+Number(c.order_value_kobo||0),0);
  return <section className="space-y-4 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 p-4 dark:border-violet-900 dark:from-violet-950/20 dark:to-fuchsia-950/15">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><div className="flex items-center gap-2"><BarChart3 className="size-5 text-violet-600"/><h2 className="text-lg font-bold">Campaign & Product Analytics</h2></div><p className="text-xs text-muted-foreground">Recorded activity only · Aggregate counts, no visitor profiles</p></div>
      <select value={days} onChange={e=>setDays(Number(e.target.value))} className="rounded-lg border bg-background px-3 py-2 text-sm"><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select>
    </div>
    {query.isLoading?<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[1,2,3,4].map(i=><div key={i} className="h-20 animate-pulse rounded-xl bg-muted"/>)}</div>:query.error?<div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{query.error instanceof Error?query.error.message:"Analytics couldn't load."}</div>:<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[
          {label:"Product views",value:totalViews,icon:Eye},
          {label:"Product clicks",value:totalClicks,icon:MousePointerClick},
          {label:"WhatsApp clicks",value:totalWhatsApp,icon:MessageCircle},
          {label:"Attributed orders",value:totalOrders,icon:ShoppingBag},
          {label:"Order value",value:money(totalOrderValue),icon:Megaphone},
        ].map(card=><div key={card.label} className="rounded-xl border bg-card p-3"><div className="flex items-center gap-1.5 text-xs text-muted-foreground"><card.icon className="size-3.5"/>{card.label}</div><p className="mt-1 text-lg font-extrabold">{typeof card.value==="number"?card.value.toLocaleString():card.value}</p></div>)}
      </div>
      <div className="space-y-2"><h3 className="font-semibold">Campaign performance</h3>{campaigns.length===0?<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Campaign metrics will appear after you run a campaign and customers interact with it.</p>:campaigns.map(c=><article key={c.campaign_id} className="rounded-xl border bg-card p-3">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-semibold">{c.campaign_title}</p><p className="truncate text-xs text-muted-foreground">{c.product_title}</p></div><span className="rounded-full bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-800 dark:bg-violet-950/50 dark:text-violet-300">{c.is_active&&new Date(c.ends_at)>new Date()?"Active":"Ended"}</span></div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4"><div><p className="text-xs text-muted-foreground">Campaign views</p><p className="font-bold">{c.campaign_views}</p></div><div><p className="text-xs text-muted-foreground">Campaign clicks</p><p className="font-bold">{c.campaign_clicks}</p></div><div><p className="text-xs text-muted-foreground">Campaign WhatsApp</p><p className="font-bold">{c.campaign_whatsapp_clicks}</p></div><div><p className="text-xs text-muted-foreground">Attributed orders</p><p className="font-bold">{c.orders}</p></div></div>
        <p className="mt-2 text-xs text-muted-foreground">Product-wide activity: {c.product_views} views · {c.product_clicks} clicks · {c.whatsapp_clicks} WhatsApp · Attributed order value: {money(c.order_value_kobo)}</p>
      </article>)}</div>
      <div className="space-y-2"><h3 className="font-semibold">Product performance</h3>{products.length===0?<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Add products to start tracking their performance.</p>:products.map(p=><div key={p.product_id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3"><p className="min-w-0 flex-1 truncate text-sm font-medium">{p.product_title}</p><div className="shrink-0 text-right text-xs"><p>{p.views} views · {p.clicks} clicks</p><p className="text-muted-foreground">{p.whatsapp_clicks} WhatsApp clicks</p></div></div>)}</div>
    </>}
  </section>;
}
