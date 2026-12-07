import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireAdmin(db: any, userId: string) {
  const { data, error } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error || data !== true) throw new Error("Administrator permission required.");
}

export const setCustomerAdminRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => z.object({ targetUserId: z.string().uuid(), enabled: z.boolean() }).parse(value))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.targetUserId === context.userId) throw new Error("You cannot change your own administrator access.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: target, error: targetError } = await db.from("profiles").select("id").eq("id", data.targetUserId).maybeSingle();
    if (targetError || !target) throw new Error("Customer account not found.");
    if (data.enabled) {
      const { error } = await db.from("user_roles").upsert({ user_id: data.targetUserId, role: "admin" }, { onConflict: "user_id,role", ignoreDuplicates: true });
      if (error) throw new Error("Could not grant administrator access.");
    } else {
      const { count, error: countError } = await db.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "admin");
      if (countError) throw new Error("Could not verify administrator safeguards.");
      if ((count ?? 0) <= 1) throw new Error("The last administrator account cannot be removed.");
      const { error } = await db.from("user_roles").delete().eq("user_id", data.targetUserId).eq("role", "admin");
      if (error) throw new Error("Could not remove administrator access.");
    }
    return { success: true };
  });

export const permanentlyDeleteCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => z.object({ targetUserId: z.string().uuid(), confirmEmail: z.string().email() }).parse(value))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.targetUserId === context.userId) throw new Error("You cannot delete your own signed-in administrator account.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: authResult, error: authError } = await db.auth.admin.getUserById(data.targetUserId);
    const targetEmail = authResult?.user?.email;
    if (authError || !targetEmail) throw new Error("Customer account not found.");
    if (targetEmail.toLowerCase() !== data.confirmEmail.toLowerCase()) throw new Error("Confirmation email does not match this account.");
    const { data: adminRole, error: roleError } = await db.from("user_roles").select("id").eq("user_id", data.targetUserId).eq("role", "admin").maybeSingle();
    if (roleError) throw new Error("Could not verify target account permissions.");
    if (adminRole) throw new Error("Remove administrator access before deleting this account.");

    const checks = await Promise.all([
      db.from("wallets").select("balance_kobo").eq("user_id", data.targetUserId).maybeSingle(),
      db.from("wallet_transactions").select("id", { count: "exact", head: true }).eq("user_id", data.targetUserId),
      db.from("vtu_purchase_attempts").select("reference", { count: "exact", head: true }).eq("user_id", data.targetUserId),
      db.from("vendor_orders").select("id", { count: "exact", head: true }).eq("owner_id", data.targetUserId),
      db.from("vendor_receipts").select("id", { count: "exact", head: true }).eq("owner_id", data.targetUserId),
      db.from("vendor_stores").select("id", { count: "exact", head: true }).eq("owner_id", data.targetUserId),
      db.from("data_drop_campaigns").select("id", { count: "exact", head: true }).eq("creator_id", data.targetUserId),
    ]);
    if (checks.some((result: any) => result.error)) throw new Error("Could not verify this account's financial and store records. No deletion was performed.");
    const [wallet, ledger, purchases, orders, receipts, stores, drops] = checks as any[];
    if ((wallet.data?.balance_kobo ?? 0) !== 0 || (ledger.count ?? 0) > 0 || (purchases.count ?? 0) > 0 ||
        (orders.count ?? 0) > 0 || (receipts.count ?? 0) > 0 || (stores.count ?? 0) > 0 || (drops.count ?? 0) > 0) {
      throw new Error("This account has wallet, VTU, Mini Shop or Data Drop records. Permanent deletion is blocked to protect financial and business history. Keep the account or handle it through a documented retention/anonymisation process.");
    }
    const { error: deleteError } = await db.auth.admin.deleteUser(data.targetUserId, false);
    if (deleteError) throw new Error("Supabase could not permanently delete this account.");
    return { success: true };
  });
