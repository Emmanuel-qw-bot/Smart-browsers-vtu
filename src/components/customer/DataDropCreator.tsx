import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getDataDropFundingQuote, fundDataDrop } from "@/lib/data-drop.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift, Info, Loader2, Plus, ShieldCheck, Clock3, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Campaign = {
  id: string; code: string; title: string; network: string; total_mb: number;
  per_claim_mb: number; max_claims: number; claimed_count: number; status: string;
  expires_at: string | null; created_at: string; total_charge_kobo?: number | null;
};
const networks = ["MTN", "Airtel", "Glo", "9mobile"] as const;
const bundleOptions = [
  { label: "500 MB", mb: 500 }, { label: "1 GB", mb: 1024 },
  { label: "2 GB", mb: 2048 }, { label: "3 GB", mb: 3072 },
  { label: "5 GB", mb: 5120 },
] as const;
const mbLabel = (mb: number) => mb >= 1024 ? `${Number((mb / 1024).toFixed(2))}GB` : `${mb}MB`;

export function DataDropCreator() {
  const qc = useQueryClient();
  const [network, setNetwork] = useState<(typeof networks)[number]>("MTN");
  const [perPersonMb, setPerPersonMb] = useState<number>(500);
  const [recipients, setRecipients] = useState("5");
  const [title, setTitle] = useState("A Smart Browsers Data Drop");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [liveLink, setLiveLink] = useState("");
  const quoteAction = useServerFn(getDataDropFundingQuote);
  const fundAction = useServerFn(fundDataDrop);
  const slots = Math.floor(Number(recipients));
  const valid = Number.isInteger(slots) && slots >= 1 && slots <= 500;
  const totalMb = valid ? perPersonMb * slots : 0;

  const campaigns = useQuery({
    queryKey: ["my-data-drop-campaigns"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("data_drop_campaigns")
        .select("id,code,title,network,total_mb,per_claim_mb,max_claims,claimed_count,status,expires_at,created_at,total_charge_kobo")
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as Campaign[];
    },
  });
  const reservations = useQuery({
    queryKey: ["my-data-drop-reservations"],
    queryFn: async () => {
      const { data, error } = await supabase.from("data_drop_reservations")
        .select("campaign_id,status,expires_at").eq("status", "reserved")
        .gt("expires_at", new Date().toISOString());
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 15000,
  });

  async function fundCampaign(id: string) {
    setBusy(true); setError(""); setNotice(""); setLiveLink("");
    try {
      const q = await quoteAction({ data: { campaignId: id } });
      const naira = (Number(q.total_charge_kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const each = (Number(q.unit_price_kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (!window.confirm(`Fund & activate this giveaway?\n\n${q.plan_name} · ${q.network}\n${q.per_claim_mb}MB × ${q.max_claims} recipients\n₦${each} per slot\nTotal Data Wallet deduction: ₦${naira}\n\nYour Data Wallet will be charged once. The share link goes live only after provider checks pass.`)) return;
      const result = await fundAction({ data: { campaignId: id } });
      const link = `${window.location.origin}/drop/${result.code}`;
      setLiveLink(link);
      setNotice("Your Data Drop is live!");
      await qc.invalidateQueries({ queryKey: ["my-data-drop-campaigns"] });
      await qc.invalidateQueries({ queryKey: ["data-wallet"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fund and activate this Data Drop.");
      await qc.invalidateQueries({ queryKey: ["my-data-drop-campaigns"] });
    } finally { setBusy(false); }
  }

  async function createDraft() {
    if (!valid) return;
    setBusy(true); setError(""); setNotice("");
    const { error: e } = await supabase.rpc("data_drop_create_draft", {
      _network: network, _total_mb: totalMb, _max_claims: slots, _title: title,
    } as any);
    setBusy(false);
    if (e) { setError(e.message); return; }
    setNotice("Draft created. The funding quote will verify that the exact bundle is available for this network.");
    await qc.invalidateQueries({ queryKey: ["my-data-drop-campaigns"] });
  }

  async function deleteDraft(id: string) {
    if (!window.confirm("Delete this unfunded Data Drop draft? This cannot be undone.")) return;
    setBusy(true); setError(""); setNotice("");
    const { error: e } = await supabase.rpc("data_drop_delete_draft", { _campaign_id: id } as any);
    setBusy(false);
    if (e) { setError(e.message); return; }
    setNotice("Unfunded Data Drop draft deleted.");
    await qc.invalidateQueries({ queryKey: ["my-data-drop-campaigns"] });
  }

  const fmt = (s: string) => new Date(s).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <section className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-indigo-950 via-violet-800 to-cyan-600 p-5 text-white shadow-xl sm:p-7">
        <div className="flex items-start gap-3"><div className="grid size-12 place-items-center rounded-2xl bg-white/15"><Gift className="size-6" /></div>
          <div><p className="text-xs font-bold uppercase tracking-[.2em] text-cyan-100">Share data with a link</p><h1 className="mt-1 text-2xl font-black sm:text-3xl">Create a Data Drop</h1><p className="mt-2 text-sm text-white/80">Choose an exact bundle size and how many people should receive it.</p></div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2">{[["Choose bundle", "Exact size"], ["Choose people", "Equal gifts"], ["Link expiry", "24 hours"]].map(([a,b]) => <div key={a} className="rounded-xl border border-white/15 bg-white/10 p-3"><p className="text-xs text-white/70">{a}</p><p className="font-bold">{b}</p></div>)}</div>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
          <h2 className="text-lg font-extrabold">Giveaway details</h2><p className="mb-4 mt-1 text-sm text-muted-foreground">Every recipient gets the same selected bundle.</p>
          <div className="space-y-4">
            <label className="block space-y-1.5"><span className="text-sm font-semibold">Giveaway name (optional)</span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} className="w-full rounded-xl border bg-background px-3 py-3 text-sm" /></label>
            <div><span className="text-sm font-semibold">Choose network</span><div className="mt-2 grid grid-cols-4 gap-2">{networks.map(n => <button key={n} type="button" onClick={() => setNetwork(n)} className={`rounded-xl border px-2 py-3 text-sm font-bold ${network === n ? "border-primary bg-primary/10 text-primary ring-1 ring-primary" : "bg-background"}`}>{n}</button>)}</div></div>
            <div><span className="text-sm font-semibold">Data bundle for each person</span><div className="mt-2 grid grid-cols-5 gap-2">{bundleOptions.map(opt => <button key={opt.mb} type="button" onClick={() => setPerPersonMb(opt.mb)} className={`rounded-xl border px-2 py-2.5 text-xs font-bold sm:text-sm ${perPersonMb === opt.mb ? "border-primary bg-primary/10 text-primary ring-1 ring-primary" : "bg-background"}`}>{opt.label}</button>)}</div></div>
            <label className="block space-y-1.5"><span className="text-sm font-semibold">Number of recipients</span><input type="number" min="1" max="500" step="1" inputMode="numeric" value={recipients} onChange={e => setRecipients(e.target.value)} className="w-full rounded-xl border bg-background px-3 py-3 text-lg font-bold" /></label>
            <div className="flex items-center justify-between rounded-xl border bg-emerald-50 px-4 py-3 dark:bg-emerald-950/30"><span className="text-sm text-emerald-800 dark:text-emerald-200">Total data required</span><strong className="text-xl text-emerald-700 dark:text-emerald-300">{valid ? mbLabel(totalMb) : "—"}</strong></div>
            {!valid && <p className="text-xs text-destructive">Enter a whole number of recipients between 1 and 500.</p>}
            <button onClick={createDraft} disabled={!valid || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3.5 font-extrabold text-white shadow-md disabled:opacity-50">{busy ? <><Loader2 className="size-4 animate-spin" /> Creating draft…</> : <><Plus className="size-4" /> Create Data Drop draft</>}</button>
          </div>
        </div>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-50 to-indigo-50 p-4 dark:border-cyan-900 dark:from-cyan-950/30 dark:to-indigo-950/30"><h3 className="font-extrabold">Your giveaway preview</h3>
            <div className="mt-4 rounded-2xl bg-gradient-to-br from-indigo-700 via-violet-700 to-cyan-600 p-4 text-center text-white shadow-lg"><Gift className="mx-auto size-7" /><p className="mt-2 text-xs font-bold uppercase tracking-widest text-white/75">Smart Browsers Data Drop</p><p className="mt-2 text-4xl font-black">{mbLabel(perPersonMb)}</p><p className="text-sm text-white/80">for each recipient</p><div className="mt-4 flex justify-center gap-3 text-xs"><span>{network}</span><span>·</span><span>{valid ? slots : 0} recipients</span></div></div>
            <div className="mt-3 space-y-2 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Total allocation</span><strong>{valid ? mbLabel(totalMb) : "—"}</strong></div><div className="flex justify-between"><span className="text-muted-foreground">Link validity</span><strong>24 hours</strong></div></div>
          </div>
          <div className="rounded-2xl border p-4"><div className="flex items-center gap-2 font-bold"><ShieldCheck className="size-5 text-emerald-600" /> Built-in protections</div><ul className="mt-3 space-y-2 text-sm text-muted-foreground"><li>• One claim per account and phone number.</li><li>• Each visitor gets a 10-minute reservation.</li><li>• Expired holds return to available slots.</li><li>• Giveaway links expire after 24 hours.</li></ul></div>
          <div className="rounded-2xl border border-cyan-200 bg-cyan-50 p-4 text-sm text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-200"><div className="flex gap-2 font-bold"><Info className="size-4" /> Provider-plan verification</div><p className="mt-1">Before your wallet is charged, the server checks for an active provider plan matching this exact network and bundle size.</p></div>
        </aside>
      </section>

      <section className="space-y-3"><div><h2 className="text-lg font-extrabold">My Data Drops</h2><p className="text-sm text-muted-foreground">Manage your giveaway drafts and active campaigns.</p></div>
        {liveLink && <div role="status" className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"><p className="font-extrabold">Your Data Drop is live!</p><p className="mt-2 break-all text-sm">{liveLink}</p><button type="button" onClick={() => void navigator.clipboard.writeText(liveLink)} className="mt-3 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white">Copy Link</button></div>}
        {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}
        {campaigns.isLoading && <div className="rounded-xl border p-5 text-sm text-muted-foreground">Loading your Data Drops…</div>}
        {campaigns.error && <div className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">Could not load Data Drops.</div>}
        {!campaigns.isLoading && !campaigns.error && !campaigns.data?.length && <div className="rounded-2xl border border-dashed p-7 text-center text-sm text-muted-foreground">You haven't created a Data Drop yet.</div>}
        {campaigns.data?.map(c => {
          const held = (reservations.data ?? []).filter(r => r.campaign_id === c.id).length;
          const available = Math.max(0, c.max_claims - c.claimed_count - held);
          return <article key={c.id} className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">{c.title}</h3><p className="mt-1 text-xs text-muted-foreground">{c.network} · {mbLabel(c.total_mb)} total · {mbLabel(c.per_claim_mb)} each</p></div>
              <div className="flex items-center gap-2"><span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">{c.status === "draft" ? "Draft — not funded" : c.status === "funded" ? "Funded" : c.status}</span>
                {c.status === "draft" && <button type="button" disabled={busy} onClick={() => void deleteDraft(c.id)} title="Delete draft" aria-label="Delete draft" className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="size-4" /></button>}</div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Recipients", c.max_claims], ["Claimed", c.claimed_count], ["Held", held], ["Available", available]].map(([label, value]) => <div key={label} className="rounded-xl bg-muted/70 p-2.5"><p className="text-xs text-muted-foreground">{label}</p><p className="font-extrabold">{value}</p></div>)}</div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" /> {c.expires_at ? `Expires: ${fmt(c.expires_at)}` : "24-hour link validity starts after funding"}</p>
            {c.status === "draft" && <button type="button" disabled={busy} onClick={() => void fundCampaign(c.id)} className="mt-3 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 font-bold text-white disabled:opacity-50">{busy ? "Processing…" : "Fund & Activate Giveaway"}</button>}
            {c.status === "active" ? <div className="mt-3 border-t pt-3"><p className="mb-2 break-all text-xs text-muted-foreground">smartbrowsers.com.ng/drop/{c.code}</p><button type="button" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/drop/${c.code}`)} className="w-full rounded-xl bg-primary px-3 py-2.5 text-sm font-bold text-primary-foreground">Copy Data Drop link</button></div> : <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">Share link unlocks after verified funding and activation. Drafts are not claimable.</div>}
          </article>;
        })}
      </section>
    </div>
  );
}
