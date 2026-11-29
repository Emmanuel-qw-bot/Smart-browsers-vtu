import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
const schema=z.object({mini_shop_enabled:z.boolean(),mini_shop_countdown_until:z.string().datetime().nullable(),mini_shop_disabled_message:z.string().min(1).max(180),datalock_enabled:z.boolean(),datalock_countdown_until:z.string().datetime().nullable(),datalock_disabled_message:z.string().min(1).max(180)});
export const getFeatureAvailability=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const {data,error}=await (supabaseAdmin as any).from("feature_availability_settings").select("mini_shop_enabled,mini_shop_countdown_until,mini_shop_disabled_message,datalock_enabled,datalock_countdown_until,datalock_disabled_message").eq("id",true).single();
 if(error)throw new Error("Feature availability settings unavailable. Apply the migration.");
 return data;
});
export const saveFeatureAvailability=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(v=>schema.parse(v)).handler(async({data,context})=>{
 const {data:admin,error:authError}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
 if(authError||!admin)throw new Error("Admin access required.");
 const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
 const {error}=await (supabaseAdmin as any).from("feature_availability_settings").update({...data,updated_at:new Date().toISOString(),updated_by:context.userId}).eq("id",true);
 if(error)throw new Error("Could not save feature availability.");
 return {success:true};
});
