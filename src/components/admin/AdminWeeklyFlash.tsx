import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Coins, Loader2, Plus, RefreshCw, Sparkles, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { canResolveWeeklyPurchase } from "@/lib/weekly-flash";
import {
  getAdminWeeklyFlash,
  resolveWeeklyFlashPurchase,
  saveWeeklyFlashPlan,
  saveWeeklyFlashSettings,
} from "@/lib/weekly-flash.functions";

const DAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

type VtuProductOption = {
  id: string;
  network_name: string;
  plan_name: string;
  data_size_mb: number | null;
  cost_kobo: number | null;
  active: boolean;
  archived: boolean;
  service: string;
};

const naira = (kobo: number | null | undefined) =>
  `₦${((Number(kobo ?? 0)) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

const toKobo = (nairaText: string) => {
  const num = Number(nairaText);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) : 0;
};

const timeForInput = (value: string | null | undefined) => (value ?? "08:00").slice(0, 5);

export function AdminWeeklyFlash() {
  const loadAdmin = useServerFn(getAdminWeeklyFlash);
  const saveSettings = useServerFn(saveWeeklyFlashSettings);
  const savePlan = useServerFn(saveWeeklyFlashPlan);
  const resolvePurchase = useServerFn(resolveWeeklyFlashPurchase);
  const [resolvingId, setResolvingId] = useState("");

  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [error, setError] = useState("");

  const [products, setProducts] = useState<VtuProductOption[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [cycles, setCycles] = useState<any[]>([]);
  const [selectedCycleId, setSelectedCycleId] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<any | null>(null);
  const [passes, setPasses] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [passCount, setPassCount] = useState(0);
  const [purchaseCount, setPurchaseCount] = useState(0);

  const [form, setForm] = useState({
    enabled: false,
    passFee: "50",
    promoShare: "40",
    guaranteedProductId: "",
    guaranteedPrice: "430",
    guaranteedCost: "430",
    guaranteedBuys: "5",
    flashAllowances: "2",
    passOpenDow: 1,
    passOpenTime: "08:00",
    dropOpenDow: 5,
    dropOpenTime: "19:00",
    weekCloseDow: 7,
    weekCloseTime: "23:59",
  });

  const [planForm, setPlanForm] = useState<{
    id?: string;
    productId: string;
    promoPrice: string;
    sortOrder: string;
    active: boolean;
  }>({
    productId: "",
    promoPrice: "",
    sortOrder: "0",
    active: true,
  });

  async function refresh(cycleId?: string) {
    setLoading(true);
    setError("");
    try {
      const [data, productsRes] = await Promise.all([
        loadAdmin({ data: cycleId ? { cycleId, page: 0 } : { page: 0 } }),
        supabase
          .from("vtu_products")
          .select("id,network_name,plan_name,data_size_mb,cost_kobo,active,archived,service")
          .eq("service", "data")
          .eq("active", true)
          .eq("archived", false)
          .order("network_name")
          .order("plan_name"),
      ]);

      const eligibleProducts = ((productsRes.data ?? []) as VtuProductOption[]).filter((p) =>
        ["MTN", "AIRTEL", "GLO"].includes(p.network_name.trim().toUpperCase()) &&
        p.data_size_mb &&
        p.cost_kobo
      );
      setProducts(eligibleProducts);

      if (data.settings) {
        const s = data.settings;
        setForm({
          enabled: Boolean(s.enabled),
          passFee: String((s.pass_fee_kobo ?? 5000) / 100),
          promoShare: String((s.promo_share_kobo ?? 4000) / 100),
          guaranteedProductId: s.guaranteed_product_id ?? "",
          guaranteedPrice: String((s.guaranteed_price_kobo ?? 43000) / 100),
          guaranteedCost: String((s.guaranteed_cost_kobo ?? 43000) / 100),
          guaranteedBuys: String(s.guaranteed_buys_per_pass ?? 5),
          flashAllowances: String(s.flash_allowances_per_winner ?? 2),
          passOpenDow: Number(s.pass_open_dow ?? 1),
          passOpenTime: timeForInput(s.pass_open_time),
          dropOpenDow: Number(s.drop_open_dow ?? 5),
          dropOpenTime: timeForInput(s.drop_open_time),
          weekCloseDow: Number(s.week_close_dow ?? 7),
          weekCloseTime: timeForInput(s.week_close_time),
        });
      }

      setPlans(data.plans ?? []);
      setCycles(data.cycles ?? []);
      setSelectedCycleId(cycleId ?? data.cycles?.[0]?.id);
      setReport(data.report ?? null);
      setPasses(data.passes ?? []);
      setPurchases(data.purchases ?? []);
      setPassCount(data.passCount ?? 0);
      setPurchaseCount(data.purchaseCount ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Weekly Flash Drop.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function settlePurchase(p: { id: string; phone: string; amount_kobo: number }, outcome: "delivered" | "refunded") {
    if (resolvingId) return;
    const question = outcome === "delivered"
      ? `Confirm the data reached ${p.phone} on your Arewabundle dashboard? The customer will NOT be refunded.`
      : `Confirm Arewabundle did NOT deliver to ${p.phone}? ${naira(p.amount_kobo)} will go back to the customer's wallet.`;
    if (!window.confirm(question)) return;
    setResolvingId(p.id);
    try {
      await resolvePurchase({ data: { purchaseId: p.id, outcome } });
      toast.success(outcome === "delivered" ? "Marked as delivered." : "Customer refunded.");
      await refresh(selectedCycleId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not settle this purchase.");
    } finally {
      setResolvingId("");
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!form.guaranteedProductId) {
      toast.error("Choose a guaranteed 1GB data plan before saving.");
      return;
    }
    setSavingSettings(true);
    try {
      await saveSettings({
        data: {
          enabled: form.enabled,
          pass_fee_kobo: toKobo(form.passFee),
          promo_share_kobo: toKobo(form.promoShare),
          guaranteed_product_id: form.guaranteedProductId,
          guaranteed_price_kobo: toKobo(form.guaranteedPrice),
          guaranteed_cost_kobo: toKobo(form.guaranteedCost),
          guaranteed_buys_per_pass: Number(form.guaranteedBuys),
          flash_allowances_per_winner: Number(form.flashAllowances),
          pass_open_dow: Number(form.passOpenDow),
          pass_open_time: form.passOpenTime,
          drop_open_dow: Number(form.dropOpenDow),
          drop_open_time: form.dropOpenTime,
          week_close_dow: Number(form.weekCloseDow),
          week_close_time: form.weekCloseTime,
        },
      });
      toast.success("Weekly Flash settings saved.");
      await refresh(selectedCycleId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSavePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!planForm.productId) {
      toast.error("Choose a provider data plan to link.");
      return;
    }
    const promoPriceKobo = toKobo(planForm.promoPrice);
    if (!promoPriceKobo) {
      toast.error("Enter a valid promo price.");
      return;
    }
    setSavingPlan(true);
    try {
      const payload = {
        ...(planForm.id ? { id: planForm.id } : {}),
        productId: planForm.productId,
        promoPriceKobo,
        active: planForm.active,
        sortOrder: Number(planForm.sortOrder || 0),
      };
      await savePlan({ data: payload });
      toast.success(planForm.id ? "Promo plan updated." : "Promo plan added.");
      setPlanForm({ productId: "", promoPrice: "", sortOrder: "0", active: true });
      await refresh(selectedCycleId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save promo plan.");
    } finally {
      setSavingPlan(false);
    }
  }

  function editPlan(plan: any) {
    setPlanForm({
      id: plan.id,
      productId: plan.product_id ?? "",
      promoPrice: String((plan.promo_price_kobo ?? 0) / 100),
      sortOrder: String(plan.sort_order ?? 0),
      active: Boolean(plan.active),
    });
  }

  const inputClass =
    "w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40";
  const labelClass = "mb-1 block text-xs font-medium text-muted-foreground";

  return (
    <section className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" />
            <h2 className="font-display text-lg font-semibold">Weekly Flash Drop</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Manage the weekly pass fee, Lagos schedule, linked MTN/Airtel/Glo plans, profit report, and claimants.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh(selectedCycleId)} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </p>
      )}

      {loading && !cycles.length ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading Weekly Flash settings…
        </div>
      ) : (
        <>
          {/* 1. Settings & Schedule */}
          <form onSubmit={handleSaveSettings} className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="size-4 text-primary" />
                <h3 className="text-sm font-semibold">Offer Rules & Weekly Schedule (Lagos Time)</h3>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                  className="size-4 accent-primary"
                />
                <span>{form.enabled ? "Offer is ON" : "Offer is OFF (safe)"}</span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className={labelClass}>Weekly pass fee (₦)</label>
                <input className={inputClass} type="number" step="1" value={form.passFee}
                  onChange={(e) => setForm((f) => ({ ...f, passFee: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>Promo pool share per pass (₦)</label>
                <input className={inputClass} type="number" step="1" value={form.promoShare}
                  onChange={(e) => setForm((f) => ({ ...f, promoShare: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>Flash buys per winner</label>
                <input className={inputClass} type="number" min="1" max="10" value={form.flashAllowances}
                  onChange={(e) => setForm((f) => ({ ...f, flashAllowances: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>Guaranteed buys per pass</label>
                <input className={inputClass} type="number" min="1" max="50" value={form.guaranteedBuys}
                  onChange={(e) => setForm((f) => ({ ...f, guaranteedBuys: e.target.value }))} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass}>Guaranteed plan (provider mapping)</label>
                <select
                  className={inputClass}
                  value={form.guaranteedProductId}
                  onChange={(e) => {
                    const picked = products.find((p) => p.id === e.target.value);
                    setForm((f) => ({
                      ...f,
                      guaranteedProductId: e.target.value,
                      guaranteedCost: picked?.cost_kobo ? String(picked.cost_kobo / 100) : f.guaranteedCost,
                    }));
                  }}
                >
                  <option value="">Choose an active data plan…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.network_name} — {p.plan_name} (cost {naira(p.cost_kobo)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Guaranteed customer price (₦)</label>
                <input className={inputClass} type="number" step="1" value={form.guaranteedPrice}
                  onChange={(e) => setForm((f) => ({ ...f, guaranteedPrice: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>Guaranteed provider cost (₦)</label>
                <input className={inputClass} type="number" step="1" value={form.guaranteedCost}
                  onChange={(e) => setForm((f) => ({ ...f, guaranteedCost: e.target.value }))} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass}>Pass opens</label>
                <div className="flex gap-2">
                  <select className={inputClass} value={form.passOpenDow}
                    onChange={(e) => setForm((f) => ({ ...f, passOpenDow: Number(e.target.value) }))}>
                    {DAYS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                  <input className={inputClass} type="time" value={form.passOpenTime}
                    onChange={(e) => setForm((f) => ({ ...f, passOpenTime: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className={labelClass}>Flash drop opens</label>
                <div className="flex gap-2">
                  <select className={inputClass} value={form.dropOpenDow}
                    onChange={(e) => setForm((f) => ({ ...f, dropOpenDow: Number(e.target.value) }))}>
                    {DAYS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                  <input className={inputClass} type="time" value={form.dropOpenTime}
                    onChange={(e) => setForm((f) => ({ ...f, dropOpenTime: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className={labelClass}>Week closes</label>
                <div className="flex gap-2">
                  <select className={inputClass} value={form.weekCloseDow}
                    onChange={(e) => setForm((f) => ({ ...f, weekCloseDow: Number(e.target.value) }))}>
                    {DAYS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                  <input className={inputClass} type="time" value={form.weekCloseTime}
                    onChange={(e) => setForm((f) => ({ ...f, weekCloseTime: e.target.value }))} />
                </div>
              </div>
            </div>

            <Button type="submit" size="sm" disabled={savingSettings}>
              {savingSettings ? "Saving…" : "Save Offer & Schedule"}
            </Button>
          </form>

          {/* 2. Promo Plans */}
          <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
            <h3 className="text-sm font-semibold">Promo Plans (MTN, Airtel, Glo)</h3>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Network</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2 pr-3">Promo price</th>
                    <th className="py-2 pr-3">Saved cost</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {plans.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-medium">{p.network_name}</td>
                      <td className="py-2 pr-3">{p.plan_name}</td>
                      <td className="py-2 pr-3">{naira(p.promo_price_kobo)}</td>
                      <td className="py-2 pr-3">{naira(p.cost_kobo)}</td>
                      <td className="py-2 pr-3">
                        <span className={p.active ? "text-primary font-medium" : "text-muted-foreground"}>
                          {p.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <button type="button" onClick={() => editPlan(p)} className="text-primary hover:underline">
                          {p.product_id ? "Edit" : "Link plan"}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!plans.length && (
                    <tr><td colSpan={6} className="py-4 text-muted-foreground">No promo plans yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleSavePlan} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className={labelClass}>{planForm.id ? "Link / update provider plan" : "Add new provider plan"}</label>
                <select className={inputClass} value={planForm.productId}
                  onChange={(e) => setPlanForm((f) => ({ ...f, productId: e.target.value }))}>
                  <option value="">Choose an active data plan…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.network_name} — {p.plan_name} (cost {naira(p.cost_kobo)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Promo price (₦)</label>
                <input className={inputClass} type="number" step="1" value={planForm.promoPrice}
                  onChange={(e) => setPlanForm((f) => ({ ...f, promoPrice: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>Sort order</label>
                <input className={inputClass} type="number" min="0" max="100" value={planForm.sortOrder}
                  onChange={(e) => setPlanForm((f) => ({ ...f, sortOrder: e.target.value }))} />
              </div>
              <div className="flex flex-wrap items-center gap-3 sm:col-span-4">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                  <input type="checkbox" checked={planForm.active}
                    onChange={(e) => setPlanForm((f) => ({ ...f, active: e.target.checked }))}
                    className="size-4 accent-primary" />
                  <span>Active on promo</span>
                </label>
                <Button type="submit" size="sm" disabled={savingPlan}>
                  <Plus className="mr-1.5 size-3.5" />
                  {savingPlan ? "Saving…" : planForm.id ? "Update Plan" : "Save Plan"}
                </Button>
                {planForm.id && (
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => setPlanForm({ productId: "", promoPrice: "", sortOrder: "0", active: true })}>
                    Cancel edit
                  </Button>
                )}
              </div>
            </form>
          </div>

          {/* 3. Weekly Profit Report */}
          <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Coins className="size-4 text-primary" />
                <h3 className="text-sm font-semibold">Weekly Profit & Budget Report</h3>
              </div>
              {cycles.length > 0 && (
                <select
                  className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs"
                  value={selectedCycleId ?? ""}
                  onChange={(e) => void refresh(e.target.value)}
                >
                  {cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      Week of {c.week_start_date} ({c.claimed_slots}/{c.total_slots} slots)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {report ? (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {[
                  { label: "Pass cash collected", value: naira(report.pass_cash_kobo) },
                  { label: "Confirmed subsidy used", value: naira(report.confirmed_purchase_loss_kobo) },
                  { label: "Held / pending subsidy", value: naira(report.pending_subsidy_kobo) },
                  { label: "Remaining commitment", value: naira(report.remaining_commitment_kobo) },
                  {
                    label: report.is_final ? "Final net contribution" : "Safe estimated profit",
                    value: naira(report.conservative_contribution_kobo),
                  },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl border border-border bg-card p-3">
                    <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                    <p className="mt-1 font-display text-base font-semibold">{stat.value}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No weekly cycle has started yet.</p>
            )}
          </div>

          {/* 4. Claimants & Purchases */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-background/60 p-4">
              <div className="mb-3 flex items-center gap-2">
                <Users className="size-4 text-primary" />
                <h3 className="text-sm font-semibold">Pass Holders ({passCount})</h3>
              </div>
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-1.5 pr-2">User</th>
                      <th className="py-1.5 pr-2">Paid</th>
                      <th className="py-1.5 pr-2">Slot</th>
                      <th className="py-1.5">Buys (F/G)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {passes.map((p) => (
                      <tr key={p.id}>
                        <td className="py-1.5 pr-2 font-mono text-[11px]">{String(p.user_id).slice(0, 8)}…</td>
                        <td className="py-1.5 pr-2">{naira(p.amount_paid_kobo)}</td>
                        <td className="py-1.5 pr-2">{p.flash_slot_claimed ? "Claimed" : "—"}</td>
                        <td className="py-1.5">{p.flash_buys_used} / {p.guaranteed_buys_used}</td>
                      </tr>
                    ))}
                    {!passes.length && (
                      <tr><td colSpan={4} className="py-3 text-muted-foreground">No pass holders yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background/60 p-4">
              <h3 className="mb-3 text-sm font-semibold">Promo Purchases ({purchaseCount})</h3>
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-1.5 pr-2">Phone</th>
                      <th className="py-1.5 pr-2">Plan</th>
                      <th className="py-1.5 pr-2">Paid</th>
                      <th className="py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {purchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-1.5 pr-2 font-mono text-[11px]">{p.phone}</td>
                        <td className="py-1.5 pr-2">{p.network_name} {p.plan_name}</td>
                        <td className="py-1.5 pr-2">{naira(p.amount_kobo)}</td>
                        <td className="py-1.5">
                          <span className="capitalize">{p.status === "uncertain" ? "Needs checking" : p.status}</span>
                          {p.provider_message && (
                            <p className="mt-0.5 max-w-[14rem] break-words text-[11px] text-muted-foreground">{p.provider_message}</p>
                          )}
                          {canResolveWeeklyPurchase(p.status, p.updated_at ?? p.created_at) && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {p.dispatched_at && (
                                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={resolvingId === p.id}
                                  onClick={() => settlePurchase(p, "delivered")}>Mark delivered</Button>
                              )}
                              <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={resolvingId === p.id}
                                onClick={() => settlePurchase(p, "refunded")}>Refund customer</Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!purchases.length && (
                      <tr><td colSpan={4} className="py-3 text-muted-foreground">No purchases yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
