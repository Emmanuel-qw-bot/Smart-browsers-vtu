import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Trophy, Loader2, Wallet, Landmark } from "lucide-react";
import { getWeeklyReferralLeaderboard, requestWeeklyReferralPayout } from "@/lib/weekly-referral-competition.functions";

const naira=(k:number)=>"₦"+(Number(k||0)/100).toLocaleString("en-NG",{maximumFractionDigits:0});
const dateLabel=(v:string)=>new Date(v).toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric"});
export function CustomerWeeklyReferralCompetition(){
 const qc=useQueryClient();
 const query=useQuery({queryKey:["weekly-referral-leaderboard"],queryFn:()=>getWeeklyReferralLeaderboard(),refetchInterval:30000});
 const request=useServerFn(requestWeeklyReferralPayout);
 const [method,setMethod]=useState<"wallet"|"bank">("wallet");
 const [bankName,setBankName]=useState("");
 const [accountNumber,setAccountNumber]=useState("");
 const [accountHolderName,setAccountHolderName]=useState("");
 const [busy,setBusy]=useState(false);
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(t)},[]);
 const data:any=query.data;
 const end=data?.week_end?new Date(data.week_end).getTime():0;
 const remaining=Math.max(0,end-now);
 const days=Math.floor(remaining/86400000),hours=Math.floor(remaining%86400000/3600000),mins=Math.floor(remaining%3600000/60000),secs=Math.floor(remaining%60000/1000);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);try{
  await request({data:{method,...(method==="bank"?{bankName,accountNumber,accountHolderName}:{})}});
  toast.success(method==="wallet"?"Your prize has been credited to your Smart Browsers wallet.":"Your bank payout request has been sent to the admin team.");
  setBankName("");setAccountNumber("");setAccountHolderName("");await qc.invalidateQueries({queryKey:["weekly-referral-leaderboard"]});
 }catch(err){toast.error(err instanceof Error?err.message:"Could not submit payout request.");}finally{setBusy(false)}}
 if(query.isLoading)return <div className="h-40 animate-pulse rounded-2xl bg-muted"/>;
 if(query.error||!data)return <p className="rounded-xl border p-4 text-sm text-destructive">Could not load the competition right now.</p>;
 return <div className="space-y-5">
  <section className="rounded-3xl bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-5 text-white shadow-lg">
   <div className="flex items-center gap-2 text-sm font-bold"><Trophy className="size-5 text-yellow-200"/> WEEKLY REFERRAL COMPETITION</div>
   <h2 className="mt-3 text-2xl font-extrabold">Invite friends. Win cash.</h2>
   <p className="mt-2 text-sm text-emerald-50">Only the first successful data purchase made by each invited friend counts. Airtime and wallet funding do not count.</p>
   <div className="mt-4 grid grid-cols-2 gap-3">
    <div className="rounded-2xl bg-white/15 p-3"><p className="text-xs text-emerald-50">1st place</p><p className="text-xl font-black">{naira(data.prizes?.first)}</p></div>
    <div className="rounded-2xl bg-white/15 p-3"><p className="text-xs text-emerald-50">2nd place</p><p className="text-xl font-black">{naira(data.prizes?.second)}</p></div>
   </div>
   <div className="mt-4 rounded-xl border border-white/20 bg-black/10 p-3">
    <p className="text-xs font-semibold text-emerald-50">{remaining>0?"Competition ends":"Competition week ended"}</p>
    {remaining>0&&<p className="mt-1 text-lg font-black tabular-nums">{days}d {String(hours).padStart(2,"0")}h {String(mins).padStart(2,"0")}m {String(secs).padStart(2,"0")}s</p>}
    <p className="mt-1 text-xs text-emerald-50">Monday 12:00 a.m. – Sunday 11:59 p.m. · Nigeria time</p>
   </div>
  </section>
  <section className="rounded-2xl border bg-card p-4">
   <div className="flex items-center justify-between gap-2"><h3 className="font-display text-lg font-bold">Leaderboard</h3><span className="text-xs text-muted-foreground">Week of {dateLabel(data.week_start)}</span></div>
   {!data.enabled&&<p className="mt-3 rounded-lg bg-muted p-3 text-sm">The competition is temporarily paused.</p>}
   <div className="mt-3 space-y-2">
    {(data.leaderboard??[]).length===0?<p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">No valid referrals yet this week. Be the first to climb the leaderboard.</p>:
     (data.leaderboard??[]).map((r:any)=><div key={r.rank} className="flex items-center gap-3 rounded-xl border p-3">
      <span className={"grid size-9 shrink-0 place-items-center rounded-full font-black "+(r.rank===1?"bg-yellow-100 text-yellow-800":r.rank===2?"bg-slate-100 text-slate-700":"bg-muted")}>{r.rank}</span>
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{r.username}</p><p className="text-xs text-muted-foreground">{r.valid_referrals} valid referrals</p></div>
      <strong className="text-sm">{r.rank<=2?naira(r.prize_kobo):"—"}</strong>
     </div>)}
   </div>
   <p className="mt-3 text-xs text-muted-foreground">Only the top two win. If there is a tie, the person who reached that referral count first ranks higher. Usernames are masked for privacy.</p>
  </section>
  <section className="rounded-2xl border bg-card p-4">
   <h3 className="font-display text-lg font-bold">Claim last week's prize</h3>
   <p className="mt-1 text-sm text-muted-foreground">Winners from the most recently completed week can choose wallet credit or bank transfer. If you did not finish in the top two, the system will tell you.</p>
   <form onSubmit={submit} className="mt-4 space-y-3">
    <div className="grid grid-cols-2 gap-2">
     <button type="button" onClick={()=>setMethod("wallet")} className={"flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold "+(method==="wallet"?"border-primary bg-primary/10":"") }><Wallet className="size-4"/> Wallet</button>
     <button type="button" onClick={()=>setMethod("bank")} className={"flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold "+(method==="bank"?"border-primary bg-primary/10":"") }><Landmark className="size-4"/> Bank transfer</button>
    </div>
    {method==="bank"&&<div className="space-y-2">
     <input value={bankName} onChange={e=>setBankName(e.target.value)} placeholder="Bank name" required maxLength={100} className="w-full rounded-xl border bg-background p-3 text-sm"/>
     <input value={accountNumber} onChange={e=>setAccountNumber(e.target.value.replace(/\D/g,"").slice(0,10))} placeholder="10-digit account number" required inputMode="numeric" maxLength={10} className="w-full rounded-xl border bg-background p-3 text-sm"/>
     <input value={accountHolderName} onChange={e=>setAccountHolderName(e.target.value)} placeholder="Account holder name" required maxLength={120} className="w-full rounded-xl border bg-background p-3 text-sm"/>
     <p className="text-xs text-muted-foreground">Your bank details are private and visible only to authorised administrators.</p>
    </div>}
    <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy?<Loader2 className="size-4 animate-spin"/>:null}Submit payout choice</button>
   </form>
  </section>
 </div>;
}
