import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canResolveWeeklyPurchase, weeklyFlashPurchaseSchema, weeklyFlashStage } from "./weekly-flash";
import type { Database } from "@/integrations/supabase/types";

type Purchase = Database["public"]["Tables"]["weekly_flash_purchases"]["Row"];
type AuthContext = { supabase: any; userId: string };

async function requireAdmin(context: AuthContext) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || data !== true) throw new Error("Administrator permission required.");
}
async function requireSafety(context: AuthContext) {
  const { data, error } = await context.supabase.rpc("weekly_flash_safety_version");
  if (error || data !== 2) throw new Error("Weekly Flash Drop is not ready yet. The administrator must apply the Step 2 safety SQL first.");
}
function purchaseResult(p: Pick<Purchase, "id" | "reference" | "status" | "amount_kobo">) {
  const status = p.status === "successful" ? "delivered" : p.status === "refunded" ? "refunded" : "pending";
  return { purchaseId: p.id, reference: p.reference, amountKobo: p.amount_kobo, status,
    message: status === "delivered" ? "The provider confirmed your data delivery." : status === "refunded" ? "Your purchase was refunded to your wallet." : "Your purchase is being checked. Please do not buy it again." };
}

export const getWeeklyFlashDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // POST because this lazily creates the saved cycle; no timer or paid job needed.
    const db = context.supabase as any;
    const { data: settings, error: settingsError } = await db.from("weekly_flash_settings")
      .select("enabled,pass_fee_kobo,guaranteed_price_kobo,guaranteed_buys_per_pass,flash_allowances_per_winner,pass_open_dow,pass_open_time,drop_open_dow,drop_open_time,week_close_dow,week_close_time").eq("id",1).single();
    if (settingsError) throw new Error("Could not load this week's offer.");
    const { data: version, error: versionError } = await db.rpc("weekly_flash_safety_version");
    if (versionError || version !== 2) return { ready:false, settings, cycle:null, plans:[], pass:null, purchases:[], stage:"paused" };
    const { data: cycle, error } = await db.rpc("weekly_flash_get_or_create_current_cycle").single();
    if (error || !cycle) throw new Error("Could not load this week's schedule.");
    const [plans, pass, purchases] = await Promise.all([
      db.from("weekly_flash_plans").select("id,network_name,plan_name,plan_size_mb,promo_price_kobo").eq("active",true).order("sort_order").order("id").limit(100),
      db.from("weekly_flash_passes").select("id,guaranteed_buys_used,flash_slot_claimed,flash_buys_used").eq("cycle_id",cycle.id).eq("user_id",context.userId).maybeSingle(),
      db.from("weekly_flash_purchases").select("id,reference,amount_kobo,status,plan_name,network_name,phone,created_at,purchase_type").eq("cycle_id",cycle.id).eq("user_id",context.userId).order("created_at",{ascending:false}).order("id").limit(30),
    ]);
    if (plans.error || pass.error || purchases.error) throw new Error("Could not load your weekly allowance.");
    return { ready:true, settings, cycle:{ id:cycle.id, pass_opens_at:cycle.pass_opens_at, drop_opens_at:cycle.drop_opens_at,
      week_closes_at:cycle.week_closes_at, pass_fee_kobo:cycle.pass_fee_kobo, guaranteed_price_kobo:cycle.guaranteed_price_kobo,
      guaranteed_buys_per_pass:cycle.guaranteed_buys_per_pass, flash_allowances_per_winner:cycle.flash_allowances_per_winner,
      total_slots:cycle.total_slots, claimed_slots:cycle.claimed_slots }, plans:plans.data??[], pass:pass.data,
      purchases:purchases.data??[], stage:weeklyFlashStage(settings.enabled,cycle.pass_opens_at,cycle.drop_opens_at,cycle.week_closes_at) };
  });

export const activateWeeklyFlashPass = createServerFn({ method:"POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({requestId:z.string().uuid()}).parse(input))
  .handler(async ({context,data}) => {
    await requireSafety(context);
    const { data: result, error } = await (context.supabase as any).rpc("weekly_flash_buy_pass",{_request_id:data.requestId});
    if (error || !result?.success) throw new Error(error?.message || "Could not activate your weekly pass.");
    return {success:true,passId:String(result.pass_id),cycleId:String(result.cycle_id)};
  });

export const purchaseWeeklyFlashData = createServerFn({ method:"POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => weeklyFlashPurchaseSchema.parse(input))
  .handler(async ({context,data}) => {
    await requireSafety(context);
    const {supabaseAdmin} = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const {data:initial,error:initError} = await (context.supabase as any).rpc("weekly_flash_init_purchase",{
      _purchase_type:data.purchaseType,_plan_id:data.planId,_phone:data.phone,_request_id:data.requestId,
    });
    if (initError || !initial?.success) throw new Error(initError?.message || "Could not reserve this purchase.");
    const {data:p,error:purchaseError} = await db.from("weekly_flash_purchases")
      .select("id,user_id,status,reference,provider_id,product_id,provider_adapter,network_id,data_plan_id,phone,amount_kobo,cost_kobo")
      .eq("id",initial.purchase_id).eq("user_id",context.userId).single();
    if (purchaseError || !p) throw new Error("Your purchase may be recorded. Do not retry with a new reference; contact support.");
    if (initial.already_exists || p.status !== "pending") return purchaseResult(p);
    const {dispatchWeeklyDelivery} = await import("./weekly-flash.server");
    const {authenticateArewabundle} = await import("./arewabundle-account.server");
    const status = await dispatchWeeklyDelivery({
      claim: async () => {
        const {data:claimed,error} = await db.rpc("weekly_flash_claim_dispatch",{_purchase_id:p.id,_user_id:context.userId});
        if (error) throw new Error("Purchase is held for review; delivery was not started.");
        return claimed === true;
      },
      authenticate: async () => {
        const [provider,product] = await Promise.all([
          db.from("vtu_providers").select("adapter,enabled,data_enabled").eq("id",p.provider_id).single(),
          db.from("vtu_products").select("active,archived,provider_id,cost_kobo,network_id,data_plan_id").eq("id",p.product_id).single(),
        ]);
        if (provider.error || product.error || provider.data?.adapter !== "arewabundle" || p.provider_adapter !== "arewabundle" ||
          !provider.data.enabled || !provider.data.data_enabled || !product.data.active || product.data.archived ||
          product.data.provider_id!==p.provider_id || Number(product.data.cost_kobo)!==Number(p.cost_kobo) ||
          product.data.network_id!==p.network_id || product.data.data_plan_id!==p.data_plan_id) {
          throw new Error("Plan unavailable before dispatch.");
        }
        const account = await authenticateArewabundle();
        return account.accessToken;
      },
      send: token => fetch("https://api.arewabundle.com.ng/api/data",{
        method:"POST",redirect:"manual",signal:AbortSignal.timeout(25000),
        headers:{Authorization:`Token ${token}`,"Content-Type":"application/json",Accept:"application/json"},
        body:JSON.stringify({network:p.network_id,phone:p.phone,data_plan:p.data_plan_id,bypass:false,"request-id":p.reference}),
      }),
      settle: async (outcome, message) => {
        const rpc = outcome === "successful" ? "weekly_flash_finalize_success" : outcome === "refunded" ? "weekly_flash_refund_purchase" : "weekly_flash_mark_uncertain";
        const args = {_purchase_id:p.id,_message:message,
          ...(outcome === "successful" ? {_provider_txn:p.reference} : {})};
        const {data:settled,error} = await db.rpc(rpc,args);
        return !error && settled?.success === true;
      },
    });
    return purchaseResult({...p,status:status === "delivered" ? "successful" : status === "refunded" ? "refunded" : "pending"});
  });

export const getAdminWeeklyFlash = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({cycleId:z.string().uuid().optional(),page:z.number().int().min(0).max(10000).default(0)}).parse(input??{}))
  .handler(async ({context,data}) => {
    await requireAdmin(context);
    const db=context.supabase as any;
    const [settings,plans,cycles] = await Promise.all([
      db.from("weekly_flash_settings").select("*").eq("id",1).single(),
      db.from("weekly_flash_plans").select("*").order("sort_order").order("id").limit(100),
      db.from("weekly_flash_cycles").select("*").order("week_start_date",{ascending:false}).limit(12),
    ]);
    if (settings.error||plans.error||cycles.error) throw new Error("Could not load weekly promotion settings.");
    const cycleId=data.cycleId??cycles.data?.[0]?.id;
    if (!cycleId) return {settings:settings.data,plans:plans.data??[],cycles:cycles.data??[],report:null,passes:[],purchases:[],passCount:0,purchaseCount:0};
    const [report,passes,purchases] = await Promise.all([
      db.rpc("weekly_flash_admin_report",{_cycle_id:cycleId}),
      db.from("weekly_flash_passes").select("id,user_id,created_at,amount_paid_kobo,flash_slot_claimed,flash_buys_used,guaranteed_buys_used",{count:"exact"}).eq("cycle_id",cycleId).order("created_at",{ascending:false}).order("id").range(data.page*50,data.page*50+49),
      db.from("weekly_flash_purchases").select("id,user_id,created_at,phone,plan_name,network_name,amount_kobo,cost_kobo,status,purchase_type,reference,provider_message,dispatched_at,updated_at",{count:"exact"}).eq("cycle_id",cycleId).order("created_at",{ascending:false}).order("id").range(data.page*50,data.page*50+49),
    ]);
    if (report.error||passes.error||purchases.error) throw new Error("Could not load the full weekly report. Apply Step 2 safety SQL first.");
    return {settings:settings.data,plans:plans.data??[],cycles:cycles.data??[],report:report.data,passes:passes.data??[],purchases:purchases.data??[],passCount:passes.count??0,purchaseCount:purchases.count??0};
  });

// The owner settles a held purchase only after checking the provider dashboard.
export const resolveWeeklyFlashPurchase = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({purchaseId:z.string().uuid(),outcome:z.enum(["delivered","refunded"])}).parse(input))
  .handler(async ({context,data}) => {
    await requireAdmin(context);
    const {supabaseAdmin} = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const {data:p,error} = await db.from("weekly_flash_purchases").select("id,status,reference,dispatched_at,updated_at").eq("id",data.purchaseId).single();
    if (error || !p) throw new Error("Purchase not found.");
    if (!canResolveWeeklyPurchase(p.status, p.updated_at)) throw new Error("Only a purchase that is held for checking can be settled here.");
    if (data.outcome === "delivered" && !p.dispatched_at) throw new Error("This request was never sent to the provider, so it can only be refunded.");
    const {data:settled,error:settleError} = data.outcome === "delivered"
      ? await db.rpc("weekly_flash_finalize_success",{_purchase_id:p.id,_provider_txn:p.reference,_message:"Administrator confirmed delivery on the provider dashboard."})
      : await db.rpc("weekly_flash_refund_purchase",{_purchase_id:p.id,_message:"Administrator confirmed no delivery on the provider dashboard."});
    if (settleError || settled?.success !== true) throw new Error(settleError?.message || "Could not settle this purchase.");
    return {success:true,status:data.outcome};
  });

const settingsSchema = z.object({
  enabled:z.boolean(),pass_fee_kobo:z.number().int().min(1).max(1000000),promo_share_kobo:z.number().int().min(1).max(1000000),
  guaranteed_product_id:z.string().uuid(),guaranteed_price_kobo:z.number().int().positive().max(10000000),
  guaranteed_cost_kobo:z.number().int().positive().max(10000000),guaranteed_buys_per_pass:z.number().int().min(1).max(50),
  flash_allowances_per_winner:z.number().int().min(1).max(10),
  pass_open_dow:z.number().int().min(1).max(7),drop_open_dow:z.number().int().min(1).max(7),week_close_dow:z.number().int().min(1).max(7),
  pass_open_time:z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),drop_open_time:z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),week_close_time:z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
}).refine(s=>s.promo_share_kobo<=s.pass_fee_kobo,{message:"Promo share cannot exceed the pass fee."});
export const saveWeeklyFlashSettings = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth]).inputValidator(input=>settingsSchema.parse(input))
  .handler(async ({context,data}) => {
    await requireAdmin(context); await requireSafety(context);
    const {error} = await (context.supabase as any).from("weekly_flash_settings").update({...data,updated_at:new Date().toISOString()}).eq("id",1);
    if (error) throw new Error(error.message || "Could not save the weekly schedule.");
    return {success:true};
  });

export const saveWeeklyFlashPlan = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator(input=>z.object({id:z.string().uuid().optional(),productId:z.string().uuid(),promoPriceKobo:z.number().int().positive().max(10000000),active:z.boolean(),sortOrder:z.number().int().min(0).max(100)}).parse(input))
  .handler(async ({context,data})=>{
    await requireAdmin(context); await requireSafety(context);
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:product,error:productError}=await supabaseAdmin.from("vtu_products").select("id,network_name,plan_name,data_size_mb,cost_kobo,service,active,archived").eq("id",data.productId).single();
    if (productError||!product||product.service!=="data"||!product.active||product.archived||!product.data_size_mb||!product.cost_kobo||!["MTN","AIRTEL","GLO"].includes(product.network_name.trim().toUpperCase())) throw new Error("Choose an active data plan with a saved actual cost.");
    const row={product_id:product.id,network_name:product.network_name.trim().toUpperCase(),plan_name:product.plan_name,plan_size_mb:product.data_size_mb,cost_kobo:product.cost_kobo,promo_price_kobo:data.promoPriceKobo,active:data.active,sort_order:data.sortOrder,updated_at:new Date().toISOString()};
    const query=data.id?(context.supabase as any).from("weekly_flash_plans").update(row).eq("id",data.id):(context.supabase as any).from("weekly_flash_plans").insert(row);
    const {error}=await query;
    if (error) throw new Error(error.message||"Could not save the promo plan.");
    return {success:true};
  });
