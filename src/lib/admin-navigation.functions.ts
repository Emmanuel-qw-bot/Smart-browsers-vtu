import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(s:any,userId:string){
  const {data,error}=await s.rpc("has_role",{_user_id:userId,_role:"admin"});
  if(error||!data)throw new Error("Administrator permission required.");
}
const countQuery=(db:any,table:string,filters:(q:any)=>any)=>filters(db.from(table).select("id",{count:"exact",head:true}));
const since24h=()=>new Date(Date.now()-24*60*60*1000).toISOString();

export const getAdminNavigationCounts=createServerFn({method:"GET"})
 .middleware([requireSupabaseAuth])
 .handler(async({context})=>{
  await assertAdmin(context.supabase,context.userId);
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const db=supabaseAdmin as any;
  const since=since24h();
  const [customers,transactions,unresolved,aircash,vendorSubscriptions]=await Promise.all([
    countQuery(db,"profiles",q=>q.gte("created_at",since)),
    countQuery(db,"wallet_transactions",q=>q.gte("created_at",since)),
    countQuery(db,"vtu_purchase_attempts",q=>q.in("status",["initiated","debited","pending","uncertain","refund_failed"])),
    countQuery(db,"airtime_cash_requests",q=>q.in("status",["pending","processing","airtime_received"])),
    countQuery(db,"vendor_subscriptions",q=>q.gte("created_at",since)),
  ]);
  const safe=(r:any)=>r?.count??0;
  return {
    customers:safe(customers),
    transactions:safe(transactions)+safe(unresolved),
    airtimeCash:safe(aircash),
    vendorSubscriptions:safe(vendorSubscriptions),
  };
});

