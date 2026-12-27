import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getWeeklyReferralLeaderboard = createServerFn({method:"GET"})
 .middleware([requireSupabaseAuth])
 .handler(async({context})=>{
  const {data,error}=await (context.supabase as any).rpc("get_weekly_referral_leaderboard");
  if(error)throw new Error("Could not load the weekly leaderboard.");
  return data as any;
 });

export const requestWeeklyReferralPayout = createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((input)=>z.object({
  method:z.enum(["wallet","bank"]),
  bankName:z.string().max(100).optional(),
  accountNumber:z.string().regex(/^\d{10}$/).optional(),
  accountHolderName:z.string().max(120).optional(),
 }).parse(input))
 .handler(async({data,context})=>{
  const {data:id,error}=await (context.supabase as any).rpc("request_weekly_referral_payout",{
   _method:data.method,_bank_name:data.bankName??null,
   _account_number:data.accountNumber??null,_account_holder_name:data.accountHolderName??null
  });
  if(error)throw new Error(error.message);
  return {success:true,id};
 });

export const getAdminWeeklyReferralCompetition = createServerFn({method:"GET"})
 .middleware([requireSupabaseAuth])
 .handler(async({context})=>{
  const {data:admin,error:roleError}=await (context.supabase as any).rpc("has_role",{_user_id:context.userId,_role:"admin"});
  if(roleError||!admin)throw new Error("Administrator permission required.");
  const {data,error}=await (context.supabase as any).rpc("get_admin_weekly_referral_competition");
  if(error)throw new Error(error.message);
  return data as any;
 });

export const saveWeeklyReferralCompetitionSettings = createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((input)=>z.object({enabled:z.boolean(),firstPrizeNaira:z.number().int().min(0).max(100000000),secondPrizeNaira:z.number().int().min(0).max(100000000)}).parse(input))
 .handler(async({data,context})=>{
  const {data:admin,error:roleError}=await (context.supabase as any).rpc("has_role",{_user_id:context.userId,_role:"admin"});
  if(roleError||!admin)throw new Error("Administrator permission required.");
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {error}=await (supabaseAdmin as any).from("weekly_referral_competition_settings").update({
   enabled:data.enabled,first_prize_kobo:data.firstPrizeNaira*100,second_prize_kobo:data.secondPrizeNaira*100,
   updated_by:context.userId,updated_at:new Date().toISOString()
  }).eq("id",true);
  if(error)throw new Error("Could not save competition settings.");
  return {success:true};
 });

export const updateWeeklyReferralPayout = createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((input)=>z.object({requestId:z.string().uuid(),status:z.enum(["processing","paid"])}).parse(input))
 .handler(async({data,context})=>{
  const {data:ok,error}=await (context.supabase as any).rpc("admin_update_weekly_referral_payout",{_request_id:data.requestId,_status:data.status});
  if(error)throw new Error(error.message);
  return {success:!!ok};
 });
