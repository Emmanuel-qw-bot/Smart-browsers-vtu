import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, History, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { setCustomerAdminRole, permanentlyDeleteCustomer } from "@/lib/customer-admin.functions";
import { supabase } from "@/integrations/supabase/client";
import { FormMessage } from "@/components/auth/AuthLayout";

function CustomerProfileHistory({ userId }: { userId: string }) {
  const history = useQuery({
    queryKey: ["admin", "customer-profile-history", userId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("profile_change_history")
        .select("id,changed_at,changed_by,changed_fields,old_values,new_values")
        .eq("profile_user_id", userId).order("changed_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (history.isLoading) return <p className="p-4 text-sm text-muted-foreground">Loading profile history…</p>;
  if (history.error) return <p className="p-4 text-sm text-destructive">Could not load history. Confirm the migration is applied and admin access is active.</p>;
  if (!history.data?.length) return <p className="p-4 text-sm text-muted-foreground">No personal-detail changes recorded yet.</p>;
  return <div className="space-y-3 p-4">{history.data.map((entry: any) => (
    <div key={entry.id} className="rounded-xl border bg-background p-3">
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>{new Date(entry.changed_at).toLocaleString("en-NG")}</span>
        <span>Changed by: {entry.changed_by === userId ? "Customer" : entry.changed_by ? "Administrator" : "System"}</span>
      </div>
      <div className="mt-2 space-y-2">{(entry.changed_fields as string[]).map((field) => (
        <div key={field} className="grid gap-1 text-sm sm:grid-cols-[110px_1fr_1fr]">
          <strong className="capitalize">{field.replace("_", " ")}</strong>
          <span className="break-all text-muted-foreground"><b>Former:</b> {String(entry.old_values[field] ?? "—")}</span>
          <span className="break-all"><b>Changed to:</b> {String(entry.new_values[field] ?? "—")}</span>
        </div>
      ))}</div>
    </div>
  ))}</div>;
}

/** Real customer list. Database policies only return rows to admins. */
export function CustomersTable() {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ["admin", "customers"],
    queryFn: async () => {
      const since = new Date(Date.now()-24*60*60*1000).toISOString();
      const [list,total,newToday,admins,virtualAccounts] = await Promise.all([
        supabase.from("profiles").select("id, full_name, username, email, phone, invite_code, registration_source, email_verified, phone_verified, created_at").order("created_at",{ascending:false}).limit(200),
        supabase.from("profiles").select("id",{count:"exact",head:true}),
        supabase.from("profiles").select("id",{count:"exact",head:true}).gte("created_at",since),
        supabase.from("user_roles").select("user_id").eq("role","admin"),
        supabase.from("customer_virtual_accounts").select("user_id, account_number, account_name, bank_name, created_at").order("created_at", { ascending: false }).limit(1000),
      ]);
      if (list.error) throw list.error;
      if (total.error) throw total.error;
      if (newToday.error) throw newToday.error;
      if (admins.error) throw admins.error;
      if (virtualAccounts.error) throw virtualAccounts.error;
      const { data: dynamicAccounts, error: dynamicAccountsError } = await supabase.from("paymentpoint_dynamic_accounts")
        .select("user_id, account_number, account_name, bank_name, created_at, status")
        .not("account_number", "is", null)
        .in("status", ["issued", "paid"])
        .order("created_at", { ascending: false })
        .limit(1000);
      if (dynamicAccountsError) throw dynamicAccountsError;
      // New PalmPay accounts are stored in paymentpoint_dynamic_accounts.
      // Preserve visibility of legacy accounts and prefer the new account per customer.
      const accountsByUser = new Map<string, any>();
      for (const account of [...(virtualAccounts.data ?? []), ...(dynamicAccounts ?? [])]) {
        if (!accountsByUser.has(account.user_id)) accountsByUser.set(account.user_id, account);
      }
      const allAccounts = [...accountsByUser.values()];
      const virtualAccountByUser = Object.fromEntries(allAccounts.map((account:any)=>[account.user_id,account.created_at]));
      const accountUserIds = [...new Set(allAccounts.map((account:any) => account.user_id as string))];
      const accountProfiles = accountUserIds.length
        ? await supabase.from("profiles").select("id, full_name, username, email, phone").in("id", accountUserIds)
        : { data: [], error: null };
      if (accountProfiles.error) throw accountProfiles.error;
      const profileByUser = Object.fromEntries((accountProfiles.data ?? []).map((profile:any) => [profile.id, profile]));
      const dedicatedAccounts = allAccounts.map((account:any) => ({
        ...account,
        customer: profileByUser[account.user_id] ?? null,
      }));
      return {data:list.data??[],total:total.count??0,newToday:newToday.count??0,adminIds:(admins.data??[]).map((r:any)=>r.user_id as string),virtualAccountByUser,dedicatedAccounts};
    },
  });
  if (isLoading) return <div className="h-40 animate-pulse rounded-2xl bg-card" />;
  if (error || !data) return <FormMessage>Couldn't load customers.</FormMessage>;
  const customers=data.data??[];
  async function toggleAdmin(customer:any, enabled:boolean) {
    if (!window.confirm(enabled ? `Give ${customer.email} administrator access? They will be able to manage the platform.` : `Remove administrator access from ${customer.email}?`)) return;
    setBusyId(customer.id);
    try { await setCustomerAdminRole({ data: { targetUserId: customer.id, enabled } }); await qc.invalidateQueries({queryKey:["admin","customers"]}); window.alert(enabled ? "Administrator access granted." : "Administrator access removed."); }
    catch (e) { window.alert(e instanceof Error ? e.message : "Could not update administrator access."); }
    finally { setBusyId(null); }
  }
  async function deleteCustomer(customer:any) {
    const typed = window.prompt(`PERMANENT ACCOUNT DELETION\nEnter this customer's email to confirm: ${customer.email}`);
    if (!typed) return;
    setBusyId(customer.id);
    try { await permanentlyDeleteCustomer({ data: { targetUserId: customer.id, confirmEmail: typed } }); await qc.invalidateQueries({queryKey:["admin","customers"]}); window.alert("Customer account permanently deleted."); }
    catch (e) { window.alert(e instanceof Error ? e.message : "Account deletion failed."); }
    finally { setBusyId(null); }
  }
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Total registered</p><p className="mt-1 text-2xl font-bold">{data.total.toLocaleString()}</p></div>
      <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Joined in last 24 hours</p><p className="mt-1 text-2xl font-bold">{data.newToday.toLocaleString()}</p></div>
      <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Dedicated accounts created</p><p className="mt-1 text-2xl font-bold">{Object.keys(data.virtualAccountByUser).length.toLocaleString()}</p></div>
      <div className="rounded-2xl border bg-card p-4"><p className="text-xs text-muted-foreground">Latest shown</p><p className="mt-1 text-2xl font-bold">{customers.length}</p></div>
    </div>
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h3 className="text-base font-bold">Customers with dedicated virtual accounts</h3><p className="text-xs text-muted-foreground">Actual issued account numbers recorded in the dedicated-account register.</p></div>
        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">{(data.dedicatedAccounts ?? []).length} accounts</span>
      </div>
      {!data.dedicatedAccounts?.length ? <div className="rounded-2xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">No issued dedicated accounts were found in the account register.</div> :
      <div className="overflow-x-auto rounded-2xl bg-card shadow-soft"><table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr>{["Customer","Username","Email","Account number","Account name","Bank","Created"].map((h)=><th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{data.dedicatedAccounts.map((account:any)=><tr key={account.user_id} className="border-t">
          <td className="px-4 py-3 font-medium">{account.customer?.full_name || "Customer"}</td>
          <td className="px-4 py-3">{account.customer?.username ? `@${account.customer.username}` : "—"}</td>
          <td className="px-4 py-3">{account.customer?.email || "—"}</td>
          <td className="px-4 py-3 font-mono font-bold tracking-wide">{account.account_number}</td>
          <td className="px-4 py-3">{account.account_name || "—"}</td>
          <td className="px-4 py-3">{account.bank_name || "—"}</td>
          <td className="px-4 py-3 whitespace-nowrap">{account.created_at ? new Date(account.created_at).toLocaleString("en-NG", { dateStyle:"medium", timeStyle:"short" }) : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    {customers.length===0 ? <div className="rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground">No customers have registered yet.</div> :
    <div className="overflow-x-auto rounded-2xl bg-card shadow-soft"><table className="w-full min-w-[820px] text-left text-sm">
      <thead className="bg-muted text-xs text-muted-foreground"><tr>{["Full name","Username","Email","Phone","Referral code","Source","Email verified","Phone verified","Joined (date & time)","Dedicated account","History","Admin controls"].map((h,i)=><th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
      <tbody>{customers.map((c) => <FragmentRow key={c.id} customer={c} dedicatedAccountCreatedAt={data.virtualAccountByUser[c.id] ?? null} isAdmin={data.adminIds.includes(c.id)} busy={busyId===c.id} expanded={expandedId===c.id} onToggle={()=>setExpandedId(expandedId===c.id?null:c.id)} onAdminToggle={(enabled)=>toggleAdmin(c,enabled)} onDelete={()=>deleteCustomer(c)} />)}</tbody>
    </table></div>}
  </div>;
}

function FragmentRow({ customer: c, dedicatedAccountCreatedAt, isAdmin, busy, expanded, onToggle, onAdminToggle, onDelete }: { customer: any; dedicatedAccountCreatedAt: string | null; isAdmin:boolean; busy:boolean; expanded: boolean; onToggle: () => void; onAdminToggle:(enabled:boolean)=>void; onDelete:()=>void }) {
  return <>
    <tr className="border-t">
      <td className="px-4 py-3 font-medium">{c.full_name}</td><td className="px-4 py-3">@{c.username}</td>
      <td className="px-4 py-3">{c.email}</td><td className="px-4 py-3">{c.phone}</td>
      <td className="px-4 py-3 font-mono text-xs">{c.invite_code}</td><td className="px-4 py-3 capitalize">{c.registration_source.replace("_"," ")}</td>
      <td className="px-4 py-3">{c.email_verified?"✓":"—"}</td><td className="px-4 py-3">{c.phone_verified?"✓":"—"}</td>
      <td className="px-4 py-3 whitespace-nowrap"><span title={c.created_at ? new Date(c.created_at).toISOString() : ""}>{c.created_at ? new Date(c.created_at).toLocaleString("en-NG", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) : "—"}</span></td>
      <td className="px-4 py-3 whitespace-nowrap">{dedicatedAccountCreatedAt ? <span className="text-green-700" title={new Date(dedicatedAccountCreatedAt).toISOString()}>✓ Created<br/><span className="text-xs text-muted-foreground">{new Date(dedicatedAccountCreatedAt).toLocaleString("en-NG", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true })}</span></span> : <span className="text-muted-foreground">Not created</span>}</td>
      <td className="px-4 py-3"><button type="button" onClick={onToggle} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold hover:bg-muted"><History className="size-3.5"/> View {expanded?<ChevronUp className="size-3.5"/>:<ChevronDown className="size-3.5"/>}</button></td>
      <td className="px-4 py-3"><div className="flex min-w-[190px] flex-col gap-1.5"><button type="button" disabled={busy} onClick={()=>onAdminToggle(!isAdmin)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold disabled:opacity-50">{isAdmin?<ShieldOff className="size-3.5"/>:<ShieldCheck className="size-3.5"/>}{isAdmin?"Remove admin":"Make admin"}</button><button type="button" disabled={busy||isAdmin} onClick={onDelete} className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 px-2 py-1.5 text-xs font-semibold text-destructive disabled:opacity-40"><Trash2 className="size-3.5"/>Delete account</button></div></td>
    </tr>
    {expanded && <tr className="border-t bg-muted/30"><td colSpan={12}><CustomerProfileHistory userId={c.id}/></td></tr>}
  </>;
}
