import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {toast} from "sonner";
import {getFeatureAvailability,saveFeatureAvailability} from "@/lib/feature-availability.functions";

const local=(v:string|null)=>v?new Date(v).toISOString().slice(0,16):"";

export function AdminFeatureAvailability(){
 const qc=useQueryClient();
 const q=useQuery({queryKey:["feature-availability-admin"],queryFn:()=>getFeatureAvailability()});
 const save=useServerFn(saveFeatureAvailability);
 const [draft,setDraft]=useState<any>(null);
 const [busy,setBusy]=useState(false);
 const s=draft??q.data;

 if(q.isLoading)return <div className="p-5">Loading feature controls…</div>;
 if(q.error||!s)return <p className="rounded-xl border p-4 text-sm text-destructive">Feature settings unavailable. Apply the migration first.</p>;

 const change=(k:string,v:any)=>setDraft({...s,[k]:v});
 async function submit(e:React.FormEvent){
  e.preventDefault();setBusy(true);
  try{
   await save({data:{
    mini_shop_enabled:s.mini_shop_enabled,
    mini_shop_countdown_until:s.mini_shop_countdown_until,
    mini_shop_disabled_message:s.mini_shop_disabled_message,
   }});
   setDraft(null);
   await qc.invalidateQueries({queryKey:["feature-availability-admin"]});
   toast.success("Feature availability saved.");
  }catch(err:any){toast.error(err.message||"Save failed");}
  finally{setBusy(false);}
 }
 return <form onSubmit={submit} className="space-y-4">
  <div className="rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 p-4 text-white">
   <h2 className="text-xl font-bold">Feature availability controls</h2>
   <p className="text-sm opacity-85">Switch Mini Shop on or off manually. Countdown expiry never enables it automatically.</p>
  </div>
  <section className="rounded-2xl border bg-card p-4 space-y-3">
   <div className="flex items-center justify-between">
    <h3 className="font-bold text-lg">Mini Shop</h3>
    <label className="flex items-center gap-2 font-semibold">
     <input type="checkbox" checked={s.mini_shop_enabled} onChange={e=>change("mini_shop_enabled",e.target.checked)}/>
     {s.mini_shop_enabled?"Enabled":"Disabled"}
    </label>
   </div>
   <label className="block text-sm">Countdown deadline (optional)
    <input type="datetime-local" className="mt-1 w-full rounded-xl border bg-background p-3" value={local(s.mini_shop_countdown_until)} onChange={e=>change("mini_shop_countdown_until",e.target.value?new Date(e.target.value).toISOString():null)}/>
    <p className="text-xs text-muted-foreground">Countdown is informational. When it reaches zero, Mini Shop remains disabled until you enable it.</p>
   </label>
   <label className="block text-sm">Customer message
    <textarea maxLength={180} rows={2} className="mt-1 w-full rounded-xl border bg-background p-3" value={s.mini_shop_disabled_message} onChange={e=>change("mini_shop_disabled_message",e.target.value)}/>
   </label>
  </section>
  <button disabled={busy} className="rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground">{busy?"Saving…":"Save settings"}</button>
 </form>;
}
