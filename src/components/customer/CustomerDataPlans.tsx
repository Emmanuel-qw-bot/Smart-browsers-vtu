import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getCustomerProducts, getRecentPurchaseRecipients, purchaseData } from "@/lib/vtu.functions";
import { PurchaseSuccessDialog, type PurchaseReceipt } from "@/components/customer/PurchaseSuccessDialog";
import { NetworkStabilityCard } from "@/components/customer/NetworkStabilityCard";

type DataProduct = {
  id: string;
  service: "data";
  network_name: string;
  plan_name: string;
  validity: string | null;
  plan_type: string | null;
  selling_price_kobo: number | null;
};
type RecentRecipient = { phone: string; networkName: string | null; service: string };

function normalizeRecipientPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) return "0" + digits.slice(3);
  if (digits.length === 10) return "0" + digits;
  return digits;
}

const PLAN_CATEGORIES = ["All Plans", "SME", "Data transfer", "Awoof", "Corporate gifting", "Gifting"] as const;

const NETWORKS = [
  { name: "MTN", mark: "MTN", logo: "https://res.cloudinary.com/paybeta/image/upload/v1713709773/Provider/VTU/800px-New-mtn-logo_wpn9qq.jpg", active: "border-yellow-400 bg-yellow-50 text-yellow-950", card: "border-yellow-300 bg-gradient-to-br from-yellow-300 via-amber-300 to-yellow-200", button: "bg-yellow-400 text-yellow-950 hover:bg-yellow-300" },
  { name: "Airtel", mark: "A", logo: "https://res.cloudinary.com/paybeta/image/upload/v1713709747/Provider/VTU/airtel_qkjpk1.png", active: "border-red-400 bg-red-50 text-red-800", card: "border-red-200 bg-gradient-to-br from-red-500 via-rose-500 to-red-400 text-white", button: "bg-red-600 text-white hover:bg-red-500" },
  { name: "Glo", mark: "Glo", logo: "https://res.cloudinary.com/paybeta/image/upload/v1713709647/Provider/VTU/glo_fpaf7m.svg", active: "border-green-400 bg-green-50 text-green-900", card: "border-green-200 bg-gradient-to-br from-green-500 via-emerald-500 to-green-400 text-white", button: "bg-green-600 text-white hover:bg-green-500" },
  { name: "9mobile", mark: "9", logo: "https://res.cloudinary.com/paybeta/image/upload/v1713709763/Provider/VTU/9mobile_iswfnh.svg", active: "border-lime-400 bg-lime-50 text-lime-900", card: "border-lime-200 bg-gradient-to-br from-lime-400 via-lime-300 to-green-200 text-lime-950", button: "bg-lime-500 text-lime-950 hover:bg-lime-400" },
] as const;

export function CustomerDataPlans() {
  const [products, setProducts] = useState<DataProduct[]>([]);
  const [network, setNetwork] = useState<string>("MTN");
  const [category, setCategory] = useState<string>("All Plans");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recents, setRecents] = useState<RecentRecipient[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [successReceipt, setSuccessReceipt] = useState<PurchaseReceipt | null>(null);
  const qc = useQueryClient();

  const selectedNetwork = NETWORKS.find((item) => item.name.toLowerCase() === network.toLowerCase()) ?? NETWORKS[0];
  const visibleProducts = useMemo(() => products.filter((p) => p.network_name.toLowerCase() === network.toLowerCase() && (category === "All Plans" || (p.plan_type ?? "").toLowerCase() === category.toLowerCase())), [products, network, category]);
  const selected = visibleProducts.find((p) => p.id === selectedId);
  const visibleRecents = recents.filter((r) => !r.networkName || r.networkName.toLowerCase() === network.toLowerCase());
  const formatPrice = (kobo: number | null) => kobo === null ? "Price unavailable" : `₦${(kobo / 100).toLocaleString("en-NG")}`;

  useEffect(() => {
    let active = true;
    Promise.all([getCustomerProducts(), Promise.resolve().then(() => getRecentPurchaseRecipients()).catch(() => [])])
      .then(([result, recent]) => {
        if (!active) return;
        const dataProducts = result.products.filter((p) => p.service === "data") as DataProduct[];
        setProducts(dataProducts);
        setRecents(recent);
        const firstNetwork = NETWORKS.find((n) => dataProducts.some((p) => p.network_name.toLowerCase() === n.name.toLowerCase()));
        const initialNetwork = firstNetwork?.name ?? "MTN";
        setNetwork(initialNetwork);
        setSelectedId(dataProducts.find((p) => p.network_name.toLowerCase() === initialNetwork.toLowerCase())?.id ?? null);
      })
      .catch(() => { if (active) setError("We couldn't load your data plans. Please refresh and try again."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function chooseNetwork(name: string) {
    setNetwork(name);
    const first = products.find((p) => p.network_name.toLowerCase() === name.toLowerCase());
    setSelectedId(first?.id ?? null);
  }

  function handlePurchase() {
    const cleanPhone = normalizeRecipientPhone(recipientPhone);
    if (!selected) { toast.error("Select a data plan first."); return; }
    if (!/^0[789][01]\d{8}$/.test(cleanPhone)) { toast.error("Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678)."); return; }
    setRecipientPhone(cleanPhone);
    setRequestId(crypto.randomUUID());
    setConfirmationOpen(true);
  }

  async function confirmPurchase() {
    if (!selected || !confirmationOpen || submitting) return;
    setSubmitting(true);
    try {
      const res = await purchaseData({ data: { productId: selected.id, phone: recipientPhone.trim(), requestId: requestId ?? crypto.randomUUID() } });
      setSuccessReceipt({ service: "data", network: selected.network_name, item: selected.plan_name, phone: recipientPhone.trim(), amountNaira: Number(selected.selling_price_kobo ?? 0) / 100, reference: res.reference, completedAt: new Date().toISOString() });
      setRecipientPhone("");
      setConfirmationOpen(false);
      setRequestId(null);
      const latest = await getRecentPurchaseRecipients();
      setRecents(latest);
      await qc.invalidateQueries({ queryKey: ["wallet"] });
      await qc.invalidateQueries({ queryKey: ["data-wallet"] });
      await qc.invalidateQueries({ queryKey: ["customer-purchase-badges"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Purchase failed or needs review.");
      // Refresh history in case the provider confirmed success while the page was waiting.
      try { setRecents(await getRecentPurchaseRecipients()); } catch { /* keep the current recent list */ }
    } finally { setSubmitting(false); }
  }

  return (
    <section className="space-y-3">
      <div className="rounded-3xl border bg-card p-3 shadow-soft sm:p-4">
        <div className="grid grid-cols-4 gap-2 sm:gap-4">
          {NETWORKS.map((item) => {
            const active = network.toLowerCase() === item.name.toLowerCase();
            return <button key={item.name} type="button" onClick={() => chooseNetwork(item.name)} aria-pressed={active} className={`flex flex-col items-center gap-0.5 rounded-lg border p-1 transition ${active ? item.active + " shadow-sm" : "border-transparent bg-muted/50 text-muted-foreground opacity-75 hover:opacity-100"}`}>
              <span className={`grid size-5 place-items-center rounded-full border bg-white shadow-sm sm:size-6 ${active ? item.active : "border-border"}`}><img src={item.logo} alt={`${item.name} logo`} className="h-5 w-5 object-contain sm:h-6 sm:w-6" /></span>
              <span className="text-xs font-semibold sm:text-sm">{item.name}</span>
            </button>;
          })}
        </div>
        <div className="mt-3">
          <label htmlFor="data-recipient-phone" className="sr-only">Recipient Phone Number</label>
          <div className="flex items-center gap-2 rounded-xl border-2 border-sky-200 bg-sky-50/70 px-2.5 py-1.5 focus-within:border-sky-400">
            <span className="text-base text-sky-700">▯</span>
            <input id="data-recipient-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="Phone number" value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-muted-foreground sm:text-base" />
            <span className="rounded-lg bg-sky-100 px-2 py-1 text-[10px] font-bold text-sky-800">☎</span>
          </div>
        </div>
      </div>

      <NetworkStabilityCard networkName={network} />

      <div className="flex gap-2 overflow-x-auto pb-2" aria-label="Data plan categories">
        {PLAN_CATEGORIES.map((item) => <button key={item} type="button" onClick={() => { setCategory(item); setSelectedId(null); }} aria-pressed={category === item} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${category === item ? "border-amber-500 bg-amber-50 text-amber-700" : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"}`}>{item}</button>)}
      </div>

      {visibleRecents.length > 0 && <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground"><span>◷</span> Recent numbers</h3>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {visibleRecents.map((recent, index) => <button key={`${recent.phone}-${index}`} type="button" onClick={() => setRecipientPhone(recent.phone)} className="flex shrink-0 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm font-semibold text-foreground hover:border-sky-400">
            <span className={`grid size-6 place-items-center rounded-full bg-white ${selectedNetwork.active}`}><img src={selectedNetwork.logo} alt="" className="h-4 w-4 object-contain" /></span>{recent.phone}
          </button>)}
        </div>
      </section>}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div><h3 className="font-display text-lg font-semibold">{network} data plans</h3><p className="text-sm text-muted-foreground">{category === "All Plans" ? "Choose a bundle to continue." : `Showing ${category} plans. Choose a bundle to continue.`}</p></div>
          {!loading && <span className="text-xs text-muted-foreground">{visibleProducts.length} plans</span>}
        </div>
        {loading && <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading data plans…</div>}
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{error}</p>}
        {!loading && !error && visibleProducts.length === 0 && <div className="rounded-2xl border border-dashed bg-card p-8 text-center"><p className="font-semibold">No {network} plans available</p><p className="mt-1 text-sm text-muted-foreground">Try another network or check back later.</p></div>}
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          {visibleProducts.map((product) => {
            const active = product.id === selectedId;
            return <button key={product.id} type="button" aria-pressed={active} onClick={() => setSelectedId(product.id)} className={`overflow-hidden rounded-2xl border text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${active ? "ring-2 ring-offset-2 ring-primary" : ""}`}>
              <div className={`min-h-16 p-2 sm:p-2.5 ${selectedNetwork.card}`}>
                <span className="inline-grid size-6 place-items-center rounded-lg border border-white/60 bg-white/90 shadow-sm"><img src={selectedNetwork.logo} alt={`${selectedNetwork.name} logo`} className="h-4 w-4 object-contain" /></span>
                <p className="mt-1.5 break-words font-display text-base font-black tracking-tight sm:text-lg">{product.plan_name}</p>
                <p className="text-[11px] font-medium opacity-90">{product.validity || "Validity not specified"}</p>
              </div>
              <div className="space-y-1.5 bg-card p-2 sm:p-2.5">
                <div className="flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Bundle price</span><span className="text-sm font-extrabold sm:text-base">{formatPrice(product.selling_price_kobo)}</span></div>
                <span className={`block rounded-lg px-2 py-1.5 text-center text-xs font-bold ${selectedNetwork.button}`}>{active ? "Selected" : "Select plan"}</span>
              </div>
            </button>;
          })}
        </div>
      </div>

      {selected && <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-soft">
        <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your selection</p><p className="mt-1 font-semibold">{selected.network_name} · {selected.plan_name}</p><p className="text-sm text-muted-foreground">{selected.validity || "Validity not specified"}</p></div><p className="text-xl font-bold">{formatPrice(selected.selling_price_kobo)}</p></div>
        <button type="button" disabled={submitting || !recipientPhone} onClick={handlePurchase} className={`h-12 w-full rounded-xl px-4 text-sm font-bold shadow transition disabled:cursor-not-allowed disabled:opacity-50 ${selectedNetwork.button}`}>Buy Now</button>
      </div>}

      <PurchaseSuccessDialog receipt={successReceipt} onClose={() => setSuccessReceipt(null)} />
      {confirmationOpen && selected && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="presentation">
        <div role="dialog" aria-modal="true" aria-labelledby="data-purchase-confirm-title" className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-5 shadow-2xl">
          <h2 id="data-purchase-confirm-title" className="text-lg font-bold">Confirm your data purchase</h2>
          <div className="space-y-2 rounded-xl bg-muted/50 p-4 text-sm"><p>Network: <strong>{selected.network_name}</strong></p><p>Plan: <strong>{selected.plan_name}</strong></p><p>Recipient: <strong>{recipientPhone}</strong></p><p>Price: <strong>{formatPrice(selected.selling_price_kobo)}</strong></p></div>
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><p className="font-semibold text-amber-700 dark:text-amber-300">Check the phone number carefully.</p><p className="mt-1">Data sent to a wrong number may not be recoverable.</p></div>
          <div className="grid grid-cols-2 gap-3"><button type="button" disabled={submitting} onClick={() => { setConfirmationOpen(false); setRequestId(null); }} className="rounded-xl border px-4 py-3 font-medium disabled:opacity-50">Cancel</button><button type="button" disabled={submitting} onClick={confirmPurchase} className={`rounded-xl px-4 py-3 font-semibold disabled:opacity-50 ${selectedNetwork.button}`}>{submitting ? "Processing..." : `Confirm & Pay ${formatPrice(selected.selling_price_kobo)}`}</button></div>
        </div>
      </div>}
    </section>
  );
}
