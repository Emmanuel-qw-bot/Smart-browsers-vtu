import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { getAdminWeeklyReferralCompetition, saveWeeklyReferralCompetitionSettings, updateWeeklyReferralPayout } from "@/lib/weekly-referral-competition.functions";
const cash=(k:number)=>"₦"+(Number(k||0)/100).toLocaleString("en-NG",{maximumFractionDigits:0});
export function AdminWeeklyReferralCompetition(){
 const qc=useQueryClient();
 const query=useQuery({queryKey:["admin-weekly-referral-competition"],queryFn:()=>getAdminWeeklyReferralCompetition()});
 const save=useServerFn(saveWeeklyReferralCompetitionSettings);
 const update=useServerFn(updateWeeklyReferralPayout);
 const [draft,setDraft]=useState<any>(null);
 const [busy,setBusy]=useState("");
 const d:any=query.data;const s=draft??d?.settings;
 async function saveSettings(){if(!s)return;setBusy("save");try{await save({data:{enabled:!!s.enabled,firstPrizeNaira:Math.round(Number(s.first_prize_kobo)/100),secondPrizeNaira:Math.round(Number(s.second_prize_kobo)/100)}});toast.success("Competition settings saved.");setDraft(null);await qc.invalidateQueries({queryKey:["admin-weekly-referral-competition"]});}catch(e){toast.error(e instanceof Error?e.message:"Could not save settings.");}finally{setBusy("");}}
 async function setStatus(id:string,status:"processing"|"paid"){setBusy(id);try{await update({data:{requestId:id,status}});toast.success(status==="paid"?"Payout marked as paid.":"Payout marked as processing.");await qc.invalidateQueries({queryKey:["admin-weekly-referral-competition"]});}catch(e){toast.error(e instanceof Error?e.message:"Could not update payout.");}finally{setBusy("");}}
 if(query.isLoading)return <div className="h-40 animate-pulse rounded-2xl bg-muted"/>;
 if(query.error||!d)return <p className="text-sm text-destructive">Could not load competition administration.</p>;
 return <div className="space-y-5">
  <section className="space-y-4 rounded-2xl border bg-card p-4">
   <div><h2 className="font-display text-lg font-bold">Competition settings</h2><p className="text-xs text-muted-foreground">These prize amounts are separate from the existing referral rewards.</p></div>
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!s.enabled} onChange={e=>setDraft({...s,enabled:e.target.checked})}/> Enable weekly competition</label>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm">1st place prize (₦)<input type="number" min="0" step="1" value={Number(s.first_prize_kobo)/100} onChange={e=>setDraft({...s,first_prize_kobo:Math.round(Number(e.target.value)*100)})} className="mt-1 w-full rounded-xl border bg-background p-3"/></label>
    <label className="text-sm">2nd place prize (₦)<input type="number" min="0" step="1" value={Number(s.second_prize_kobo)/100} onChange={e=>setDraft({...s,second_prize_kobo:Math.round(Number(e.target.value)*100)})} className="mt-1 w-full rounded-xl border bg-background p-3"/></label>
   </div>
   <button disabled={busy==="save"} onClick={saveSettings} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">{busy==="save"?<Loader2 className="size-4 animate-spin"/>:<Save className="size-4"/>}Save settings</button>
   <p className="text-xs text-muted-foreground">Weeks run Monday 12:00 a.m. through Sunday 11:59 p.m. Nigeria time. First to reach a tied referral count ranks higher.</p>
  </section>
  <section className="space-y-3 rounded-2xl border bg-card p-4">
   <div><h2 className="font-display text-lg font-bold">Winner payout requests</h2><p className="text-xs text-muted-foreground">Bank details in this section are private. Do not share screenshots or export them publicly.</p></div>
   {(d.payouts??[]).length===0?<p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">No payout requests yet.</p>:
    (d.payouts??[]).map((p:any)=><article key={p.id} className="space-y-3 rounded-xl border p-3">
     <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{p.full_name||p.username||"Winner"} · @{p.username}</p><p className="text-xs text-muted-foreground">Place {p.place} · Week of {new Date(p.week_start+"T00:00:00").toLocaleDateString("en-NG")} · {new Date(p.requested_at).toLocaleString("en-NG")}</p></div><div className="text-right"><strong>{cash(p.amount_kobo)}</strong><p className="text-xs capitalize text-muted-foreground">{p.status}</p></div></div>
     <div className="rounded-lg bg-muted/60 p-3 text-sm"><p><strong>Method:</strong> {p.payout_method==="bank"?"Bank transfer":"Smart Browsers wallet"}</p>{p.payout_method==="bank"&&<div className="mt-2 space-y-1"><p><strong>Bank:</strong> {p.bank_name}</p><p><strong>Account number:</strong> {p.account_number}</p><p><strong>Account holder:</strong> {p.account_holder_name}</p></div>}</div>
     {p.payout_method==="bank"&&p.status!=="paid"&&<div className="flex flex-wrap gap-2">{p.status==="pending"&&<button disabled={busy===p.id} onClick={()=>setStatus(p.id,"processing")} className="rounded-lg border px-3 py-2 text-xs font-semibold">Mark processing</button>}<button disabled={busy===p.id} onClick={()=>setStatus(p.id,"paid")} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">{busy===p.id?<Loader2 className="size-3 animate-spin"/>:"Mark paid"}</button></div>}
    </article>)}
  </section>
 </div>;
}
