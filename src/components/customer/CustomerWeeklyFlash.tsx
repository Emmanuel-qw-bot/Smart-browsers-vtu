import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { activateWeeklyFlashPass, getWeeklyFlashDashboard, purchaseWeeklyFlashData } from "@/lib/weekly-flash.functions";
import { weeklyFlashStage } from "@/lib/weekly-flash";

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const formatSize = (mb: number) => mb >= 1024 ? `${Number((mb / 1024).toFixed(2))}GB` : `${mb}MB`;
const countdown = (target: string, now: number) => {
  const diff = Date.parse(target) - now;
  if (!Number.isFinite(diff) || diff <= 0) return "Now";
  const sec = Math.floor(diff / 1000), days = Math.floor(sec / 86400), hours = Math.floor(sec % 86400 / 3600), mins = Math.floor(sec % 3600 / 60), secs = sec % 60;
  return days ? `${days}d ${hours}h ${mins}m` : hours ? `${hours}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;
};
function purchaseStatus(status: string) {
  if (status === "successful") return { label: "Delivered", hint: "The provider confirmed your data delivery.", Icon: CheckCircle2 };
  if (status === "refunded") return { label: "Refunded", hint: "This purchase was refunded to your wallet.", Icon: RefreshCw };
  return { label: "Pending — being checked", hint: "Please do not buy again while delivery is being confirmed.", Icon: AlertTriangle };
}

export function CustomerWeeklyFlash() {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(Date.now());
  const [confirmPass, setConfirmPass] = useState(false);
  const [purchaseType, setPurchaseType] = useState<"flash" | "guaranteed">("flash");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [phone, setPhone] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const passRequestId = useRef<string | null>(null);
  const buyRequestId = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dashboard = useQuery({ queryKey: ["weekly-flash-dashboard"], queryFn: () => getWeeklyFlashDashboard(), refetchInterval: 20000 });
  const data = dashboard.data;
  const cycle = data?.cycle ?? null;
  const plans = data?.plans ?? [];
  const pass = data?.pass ?? null;
  const purchases = data?.purchases ?? [];
  const settings = data?.settings;
  const stage = useMemo(() => !settings || !cycle ? "paused" as const : weeklyFlashStage(settings.enabled, cycle.pass_opens_at, cycle.drop_opens_at, cycle.week_closes_at, now), [settings, cycle, now]);

  useEffect(() => { if (!selectedPlanId && plans[0]) setSelectedPlanId(plans[0].id); }, [plans, selectedPlanId]);
  const selectedPlan = plans.find((p: any) => p.id === selectedPlanId) ?? plans[0] ?? null;
  const slotsLeft = cycle ? Math.max(0, cycle.total_slots - cycle.claimed_slots) : 0;
  const guaranteedLeft = cycle ? Math.max(0, cycle.guaranteed_buys_per_pass - (pass?.guaranteed_buys_used ?? 0)) : 0;
  const flashLeft = cycle ? Math.max(0, cycle.flash_allowances_per_winner - (pass?.flash_buys_used ?? 0)) : 0;
  const canActivate = Boolean(data?.ready && !pass && (stage === "joining" || stage === "flash"));
  const canGuaranteed = Boolean(pass && guaranteedLeft > 0 && (stage === "joining" || stage === "flash"));
  const canFlash = Boolean(pass && stage === "flash" && flashLeft > 0 && (pass.flash_slot_claimed || slotsLeft > 0) && selectedPlan);

  const activate = useMutation({
    mutationFn: () => {
      passRequestId.current ??= crypto.randomUUID();
      return activateWeeklyFlashPass({ data: { requestId: passRequestId.current } });
    },
    onSuccess: async () => {
      passRequestId.current = null; setConfirmPass(false);
      setNotice({ tone: "ok", text: "Your weekly pass is active. Guaranteed weekly rate access is now unlocked." });
      await queryClient.invalidateQueries({ queryKey: ["weekly-flash-dashboard"] });
    },
    onError: (err) => { passRequestId.current = null; setNotice({ tone: "err", text: err instanceof Error ? err.message : "Could not activate your weekly pass." }); },
  });

  const buy = useMutation({
    mutationFn: () => {
      buyRequestId.current ??= crypto.randomUUID();
      return purchaseWeeklyFlashData({ data: { purchaseType, planId: purchaseType === "flash" ? (selectedPlan?.id ?? null) : null, phone: phone.trim(), requestId: buyRequestId.current } });
    },
    onSuccess: async (res) => {
      buyRequestId.current = null; setPhone("");
      setNotice({ tone: res.status === "delivered" ? "ok" : "warn", text: res.message });
      await queryClient.invalidateQueries({ queryKey: ["weekly-flash-dashboard"] });
    },
    onError: (err) => { buyRequestId.current = null; setNotice({ tone: "err", text: err instanceof Error ? err.message : "Could not complete this purchase. Check your purchase list before retrying." }); },
  });

  if (dashboard.isLoading) return <div className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Loading Weekly Flash Drop…</div>;
  if (dashboard.error || !data) return <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">Could not load Weekly Flash Drop right now. Please refresh and try again.</div>;
  if (!data.ready || !cycle) return <div className="rounded-2xl border bg-card p-6 text-center"><p className="font-display text-lg font-bold">Weekly Flash Drop is getting ready</p><p className="mt-1 text-sm text-muted-foreground">Check back soon — weekly promo deals are not live yet.</p></div>;

  const stageInfo = {
    paused: { title: "Paused", subtitle: "This week's offer is currently paused by the team." },
    upcoming: { title: "Opens Soon", subtitle: "Get your wallet ready before the weekly pass opens.", label: "Pass opens in", target: cycle.pass_opens_at },
    joining: { title: "Pass Open", subtitle: "Activate your weekly pass to unlock the guaranteed rate.", label: "Flash drop opens in", target: cycle.drop_opens_at },
    flash: { title: "Drop Live", subtitle: "Flash promo slots are open while supplies last.", label: "Week closes in", target: cycle.week_closes_at },
    ended: { title: "Closed", subtitle: "This week's cycle has ended. Check back for the next cycle." },
  } as const;
  const current = stageInfo[stage];

  return <div className="space-y-5">
    <section className="rounded-3xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary"><Sparkles className="size-3.5" /> WEEKLY FLASH DROP</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-3 py-1 text-xs font-semibold"><Clock className="size-3.5" />{current.title}</span>
      </div>
      <h2 className="mt-3 font-display text-2xl font-extrabold">{stage === "flash" ? "Grab discounted data while slots last" : "Weekly promo data & guaranteed rate"}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{current.subtitle}</p>
      {"target" in current && <div className="mt-4 flex items-center justify-between rounded-2xl border bg-muted/50 px-4 py-3"><div><p className="text-xs text-muted-foreground">{current.label}</p><p className="font-display text-lg font-extrabold">{countdown(current.target, now)}</p></div><div className="text-right"><p className="text-xs text-muted-foreground">Flash slots left</p><p className="font-display text-lg font-extrabold">{slotsLeft} / {cycle.total_slots}</p></div></div>}
      {plans.length > 0 && <div className="mt-4 grid gap-2.5 sm:grid-cols-3">{plans.map((p: any) => <div key={p.id} className="rounded-2xl border bg-background p-3.5"><p className="text-[11px] font-bold uppercase text-muted-foreground">{p.network_name}</p><p className="mt-0.5 font-display text-lg font-extrabold">{formatSize(p.plan_size_mb)}</p><p className="mt-1 font-display text-xl font-black text-primary">{naira(p.promo_price_kobo)}</p></div>)}</div>}
      <div className="mt-4 rounded-2xl border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
        <p className="font-semibold text-foreground">How this week works (read before paying)</p>
        <ul className="mt-1.5 list-disc space-y-1 pl-4">
          <li>Weekly pass costs <strong className="text-foreground">{naira(cycle.pass_fee_kobo)}</strong> from your wallet.</li>
          <li>Every pass holder gets <strong className="text-foreground">{cycle.guaranteed_buys_per_pass} guaranteed 1GB buys at {naira(cycle.guaranteed_price_kobo)}</strong> this week.</li>
          <li>Flash promo slots are limited. Claiming a slot gives up to <strong className="text-foreground">{cycle.flash_allowances_per_winner} promo buys</strong> while slots remain.</li>
        </ul>
      </div>
    </section>

    {notice && <div className={"rounded-2xl border p-4 text-sm font-medium " + (notice.tone === "ok" ? "border-primary/30 bg-primary/10 text-primary" : notice.tone === "warn" ? "border-border bg-muted text-foreground" : "border-destructive/30 bg-destructive/10 text-destructive")}>{notice.text}</div>}

    <section className="rounded-3xl border bg-card p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3"><div><h3 className="font-display text-lg font-bold">Your Weekly Pass</h3><p className="mt-0.5 text-sm text-muted-foreground">{pass ? "Pass active for this week." : `Pay ${naira(cycle.pass_fee_kobo)} from your wallet to join this week.`}</p></div>{pass && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary"><ShieldCheck className="size-3.5" />Active</span>}</div>
      {pass ? <div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-2xl border bg-muted/40 p-3.5"><p className="text-xs text-muted-foreground">Guaranteed 1GB buys left</p><p className="mt-1 font-display text-xl font-extrabold">{guaranteedLeft} / {cycle.guaranteed_buys_per_pass}</p><p className="text-xs text-muted-foreground">{naira(cycle.guaranteed_price_kobo)} each</p></div><div className="rounded-2xl border bg-muted/40 p-3.5"><p className="text-xs text-muted-foreground">Flash promo buys left</p><p className="mt-1 font-display text-xl font-extrabold">{flashLeft} / {cycle.flash_allowances_per_winner}</p><p className="text-xs text-muted-foreground">{pass.flash_slot_claimed ? "Your flash slot is reserved." : slotsLeft > 0 ? "Slot not claimed yet." : "All flash slots claimed."}</p></div></div> : <div className="mt-4">{!confirmPass ? <button type="button" disabled={!canActivate || activate.isPending} onClick={() => { setNotice(null); setConfirmPass(true); }} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"><Wallet className="size-4" />{canActivate ? `Activate Weekly Pass (${naira(cycle.pass_fee_kobo)})` : "Pass not open right now"}</button> : <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4"><p className="text-sm font-semibold">Confirm wallet charge of {naira(cycle.pass_fee_kobo)}</p><p className="text-xs text-muted-foreground">You get {cycle.guaranteed_buys_per_pass} guaranteed 1GB buys at {naira(cycle.guaranteed_price_kobo)} this week, plus access to limited flash promo slots.</p><div className="flex gap-2"><button type="button" disabled={activate.isPending} onClick={() => activate.mutate()} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">{activate.isPending ? "Activating…" : "Yes, charge wallet"}</button><button type="button" disabled={activate.isPending} onClick={() => { passRequestId.current = null; setConfirmPass(false); }} className="rounded-xl border bg-background px-4 py-2.5 text-sm font-semibold">Cancel</button></div></div>}</div>}
    </section>

    {pass && <section className="rounded-3xl border bg-card p-5 shadow-soft">
      <h3 className="font-display text-lg font-bold">Buy Data</h3>
      <div className="mt-3 grid grid-cols-2 gap-2">{(["flash", "guaranteed"] as const).map(type => <button key={type} type="button" onClick={() => { buyRequestId.current = null; setPurchaseType(type); }} className={"rounded-xl border px-3 py-2.5 text-sm font-bold " + (purchaseType === type ? "border-primary bg-primary/10 text-primary" : "bg-background text-muted-foreground")}>{type === "flash" ? `Flash Promo (${flashLeft})` : `Guaranteed 1GB (${guaranteedLeft})`}</button>)}</div>
      {purchaseType === "flash" ? <div className="mt-4 grid gap-2 sm:grid-cols-3">{plans.map((p: any) => <button key={p.id} type="button" onClick={() => { buyRequestId.current = null; setSelectedPlanId(p.id); }} className={"rounded-2xl border p-3 text-left " + (selectedPlan?.id === p.id ? "border-primary bg-primary/10" : "bg-background")}><p className="text-[11px] font-bold text-muted-foreground">{p.network_name}</p><p className="font-display text-base font-extrabold">{formatSize(p.plan_size_mb)} — {p.plan_name}</p><p className="mt-0.5 text-sm font-bold text-primary">{naira(p.promo_price_kobo)}</p></button>)}</div> : <div className="mt-4 rounded-2xl border bg-muted/40 p-3.5 text-sm">Guaranteed 1GB plan — <strong>{naira(cycle.guaranteed_price_kobo)}</strong></div>}
      <div className="mt-4 space-y-2"><label htmlFor="wf-phone" className="text-xs font-semibold">Phone number to receive data</label><input id="wf-phone" type="tel" inputMode="numeric" placeholder="08012345678" value={phone} onChange={e => { buyRequestId.current = null; setPhone(e.target.value); }} className="w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-primary" /></div>
      <button type="button" disabled={buy.isPending || phone.trim().length < 10 || (purchaseType === "flash" ? !canFlash : !canGuaranteed)} onClick={() => { setNotice(null); buy.mutate(); }} className="mt-4 w-full rounded-2xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-50">{buy.isPending ? "Sending request…" : purchaseType === "flash" ? canFlash && selectedPlan ? `Buy ${formatSize(selectedPlan.plan_size_mb)} for ${naira(selectedPlan.promo_price_kobo)}` : stage !== "flash" ? "Flash drop is not open yet" : "No flash buys available" : canGuaranteed ? `Buy Guaranteed 1GB for ${naira(cycle.guaranteed_price_kobo)}` : "No guaranteed buys left"}</button>
    </section>}

    <section className="rounded-3xl border bg-card p-5 shadow-soft"><h3 className="font-display text-lg font-bold">Your Purchases This Week</h3>{purchases.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No purchases yet this week.</p> : <div className="mt-3 space-y-2.5">{purchases.map((p: any) => { const meta = purchaseStatus(p.status); const Icon = meta.Icon; return <article key={p.id} className="rounded-2xl border bg-background p-3.5"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-bold">{p.network_name} · {p.plan_name} ({p.purchase_type === "flash" ? "Flash" : "Guaranteed"})</p><p className="mt-0.5 text-xs text-muted-foreground">{p.phone} · {naira(p.amount_kobo)} · {new Date(p.created_at).toLocaleString("en-NG")}</p></div><span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold"><Icon className="size-3.5" />{meta.label}</span></div><p className="mt-2 text-xs text-muted-foreground">{meta.hint}</p><p className="mt-1 text-[10px] text-muted-foreground">Ref: {p.reference}</p></article>; })}</div>}</section>
  </div>;
}
