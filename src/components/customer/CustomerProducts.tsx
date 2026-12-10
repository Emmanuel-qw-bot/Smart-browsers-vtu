import { useEffect, useState } from "react";
import { getCustomerProducts, getRecentPurchaseRecipients, purchaseAirtime, purchaseData } from "@/lib/vtu.functions";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { PurchaseSuccessDialog, type PurchaseReceipt } from "@/components/customer/PurchaseSuccessDialog";

type Product = {
  id: string;
  service: "data" | "airtime";
  network_name: string;
  plan_name: string;
  validity: string | null;
  selling_price_kobo: number | null;
  min_amount_kobo: number | null;
  max_amount_kobo: number | null;
};
type RecentRecipient = { phone: string; networkName: string | null; service: string };
function normalizeRecipientPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) return "0" + digits.slice(3);
  if (digits.length === 10) return "0" + digits;
  return digits;
}

const NETWORKS = [
  { id: 1, name: "MTN", mark: "MTN", active: "border-yellow-400 bg-yellow-50 text-yellow-950", button: "bg-yellow-400 text-yellow-950 hover:bg-yellow-300" },
  { id: 3, name: "Airtel", mark: "A", active: "border-red-400 bg-red-50 text-red-800", button: "bg-red-600 text-white hover:bg-red-500" },
  { id: 2, name: "Glo", mark: "Glo", active: "border-green-400 bg-green-50 text-green-900", button: "bg-green-600 text-white hover:bg-green-500" },
  { id: 4, name: "9mobile", mark: "9", active: "border-lime-400 bg-lime-50 text-lime-900", button: "bg-lime-500 text-lime-950 hover:bg-lime-400" },
] as const;

export function CustomerProducts({ service }: { service: "data" | "airtime" }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [purchasesAvailable, setPurchasesAvailable] = useState(false);
  const [networkId, setNetworkId] = useState(1);
  const [networkName, setNetworkName] = useState("MTN");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("100");
  const [submitting, setSubmitting] = useState(false);
  const [selectedDataPlan, setSelectedDataPlan] = useState<Product | null>(null);
  const [dataRecipient, setDataRecipient] = useState("");
  const [confirmation, setConfirmation] = useState<"data" | "airtime" | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [recents, setRecents] = useState<RecentRecipient[]>([]);
  const [successReceipt, setSuccessReceipt] = useState<PurchaseReceipt | null>(null);
  const qc = useQueryClient();
  const activeNetwork = NETWORKS.find((n) => n.name.toLowerCase() === networkName.toLowerCase()) ?? NETWORKS[0];
  const formatPrice = (kobo: number | null) => kobo === null ? "Price unavailable" : `₦${(kobo / 100).toLocaleString("en-NG")}`;
  const visibleRecents = recents.filter((r) => r.networkName?.toLowerCase() === networkName.toLowerCase());

  useEffect(() => {
    let active = true;
    getCustomerProducts()
      .then((result) => {
        if (!active) return;
        setPurchasesAvailable(result.purchasesAvailable === true);
        setProducts(result.products.filter((p) => p.service === service).map((p) => ({ ...p, service })));
      })
      .catch(() => { if (active) setError("We couldn't load products. Please try again."); })
      .finally(() => { if (active) setLoading(false); });
    Promise.resolve().then(() => getRecentPurchaseRecipients()).then((rows) => { if (active) setRecents(rows); }).catch(() => { /* Recent history is optional; purchases remain available. */ });
    return () => { active = false; };
  }, [service]);

  async function refreshRecents() {
    try { setRecents(await getRecentPurchaseRecipients()); } catch { /* Do not block a purchase on history refresh. */ }
  }

  async function confirmPurchase() {
    if (!confirmation || submitting) return;
    setSubmitting(true);
    try {
      if (confirmation === "data" && selectedDataPlan) {
        if (!purchasesAvailable) { toast.error("Data purchases are still being tested. Your wallet has not been charged."); return; }
        const result = await purchaseData({ data: { productId: selectedDataPlan.id, phone: dataRecipient.trim(), requestId: requestId ?? crypto.randomUUID() } });
        setSuccessReceipt({ service: "data", network: selectedDataPlan.network_name, item: selectedDataPlan.plan_name, phone: dataRecipient.trim(), amountNaira: Number(selectedDataPlan.selling_price_kobo ?? 0) / 100, reference: result.reference, completedAt: new Date().toISOString() });
        setDataRecipient("");
        setSelectedDataPlan(null);
      } else if (confirmation === "airtime") {
        const res = await purchaseAirtime({ data: { networkId, networkName, phone: phone.trim(), amountNaira: parseInt(amount, 10), requestId: requestId ?? crypto.randomUUID() } });
        setSuccessReceipt({ service: "airtime", network: networkName, item: "Airtime", phone: phone.trim(), amountNaira: Number(amount), reference: res.reference, completedAt: new Date().toISOString() });
        setPhone("");
      }
      setConfirmation(null);
      setRequestId(null);
      await refreshRecents();
      await qc.invalidateQueries({ queryKey: ["wallet"] });
      if (confirmation === "data") await qc.invalidateQueries({ queryKey: ["customer-purchase-badges"] });
      await qc.invalidateQueries({ queryKey: ["admin", "ledger"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Purchase needs review.");
      await refreshRecents();
    } finally { setSubmitting(false); }
  }

  function handleDataBuy() {
    if (!selectedDataPlan) { toast.error("Select a data plan first."); return; }
    const normalizedPhone = normalizeRecipientPhone(dataRecipient);
    if (!/^0[789][01]\d{8}$/.test(normalizedPhone)) { toast.error("Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678)."); return; }
    setDataRecipient(normalizedPhone);
    setRequestId(crypto.randomUUID());
    setConfirmation("data");
  }

  function handleBuy(e: React.FormEvent) {
    e.preventDefault();
    const numAmount = parseInt(amount, 10);
    if (!numAmount || numAmount < 50 || numAmount > 10000) { toast.error("Enter an amount between ₦50 and ₦10,000."); return; }
    const normalizedPhone = normalizeRecipientPhone(phone);
    if (!/^0[789][01]\d{8}$/.test(normalizedPhone)) { toast.error("Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678)."); return; }
    setPhone(normalizedPhone);
    setRequestId(crypto.randomUUID());
    setConfirmation("airtime");
  }

  return (
    <div className="space-y-5">
      {!purchasesAvailable && <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"><p className="font-semibold">Purchases are not available yet</p><p className="mt-1 text-muted-foreground">We are completing provider verification. You can view available plans, but no order will be submitted or wallet charged.</p></div>}
      {service === "airtime" ? (
        <form onSubmit={handleBuy} className="space-y-3 rounded-3xl border bg-card p-3 shadow-soft sm:p-4">
          <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
            {NETWORKS.map((net) => <button key={net.id} type="button" onClick={() => { setNetworkId(net.id); setNetworkName(net.name); }} aria-pressed={networkId === net.id} className={`flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 transition ${networkId === net.id ? net.active + " shadow-sm" : "border-transparent bg-muted/50 text-muted-foreground opacity-75 hover:opacity-100"}`}>
              <span className={`grid size-9 place-items-center rounded-full border-[3px] bg-white text-sm font-black shadow-sm ${networkId === net.id ? net.active : "border-border"}`}>{net.mark}</span><span className="text-xs font-semibold sm:text-sm">{net.name}</span>
            </button>)}
          </div>
          <div>
            <label htmlFor="airtime-recipient-phone" className="sr-only">Recipient phone number</label>
            <div className="flex items-center gap-3 rounded-2xl border-2 border-sky-200 bg-sky-50/70 px-3 py-2.5 focus-within:border-sky-400">
              <span className="text-2xl text-sky-700">▯</span><input id="airtime-recipient-phone" type="tel" required inputMode="tel" autoComplete="tel" placeholder="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} className="min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-muted-foreground sm:text-lg" />
            </div>
          </div>
          {visibleRecents.length > 0 && <div className="space-y-2"><p className="text-sm font-semibold text-muted-foreground">◷ Recent numbers</p><div className="flex gap-2 overflow-x-auto pb-2">{visibleRecents.map((r, i) => <button key={r.phone + i} type="button" onClick={() => setPhone(r.phone)} className="flex shrink-0 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm font-semibold"><span className={`grid size-8 place-items-center rounded-full bg-white text-[10px] font-black ${activeNetwork.active}`}>{activeNetwork.mark}</span>{r.phone}</button>)}</div></div>}
          <div><label htmlFor="airtime-amount" className="text-xs font-semibold uppercase text-muted-foreground">Amount (₦50 – ₦10,000)</label><input id="airtime-amount" type="number" min="50" max="10000" step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border bg-background px-3 text-lg font-semibold" /></div>
          <button type="submit" disabled={submitting} className={`h-12 w-full rounded-xl px-4 text-sm font-bold shadow transition disabled:opacity-50 ${activeNetwork.button}`}>{submitting ? "Processing..." : `Pay ₦${parseInt(amount || "0", 10).toLocaleString("en-NG")} Airtime`}</button>
        </form>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:gap-3">{products.map((product) => <button key={product.id} type="button" onClick={() => setSelectedDataPlan(product)} className={`rounded-xl border p-2.5 text-left ${selectedDataPlan?.id === product.id ? "border-primary ring-2 ring-primary/20" : "bg-card"}`}><p className="break-words text-sm font-bold sm:text-base">{product.plan_name}</p><p className="text-sm text-muted-foreground">{product.network_name} · {product.validity}</p><p className="mt-1 text-sm font-bold">{formatPrice(product.selling_price_kobo)}</p></button>)}</div>
          <label className="block text-sm font-semibold">Recipient phone number<input value={dataRecipient} onChange={(e) => setDataRecipient(e.target.value)} placeholder="08012345678" className="mt-2 w-full rounded-xl border bg-background px-3 py-3" /></label>
          <button type="button" onClick={handleDataBuy} disabled={!selectedDataPlan || submitting} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground">Buy data</button>
        </div>
      )}
      {loading && <p className="text-sm text-muted-foreground">Loading available products…</p>}
      {error && <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{error}</p>}
      <PurchaseSuccessDialog receipt={successReceipt} onClose={() => setSuccessReceipt(null)} />
      {confirmation && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation"><div role="dialog" aria-modal="true" aria-labelledby="purchase-confirm-title" className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-5 shadow-2xl">
        <h2 id="purchase-confirm-title" className="text-lg font-bold">Confirm your purchase</h2>
        <div className="space-y-2 rounded-xl bg-muted/50 p-4 text-sm"><p>Network: <strong>{confirmation === "data" ? selectedDataPlan?.network_name : networkName}</strong></p>{confirmation === "data" ? <p>Plan: <strong>{selectedDataPlan?.plan_name}</strong></p> : <p>Airtime: <strong>₦{parseInt(amount || "0", 10).toLocaleString("en-NG")}</strong></p>}<p>Recipient: <strong>{confirmation === "data" ? dataRecipient : phone}</strong></p><p>Amount: <strong>{confirmation === "data" ? formatPrice(selectedDataPlan?.selling_price_kobo ?? null) : `₦${parseInt(amount || "0", 10).toLocaleString("en-NG")}`}</strong></p></div>
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><p className="font-semibold text-amber-700 dark:text-amber-300">Check the phone number carefully.</p><p className="mt-1">Airtime or data sent to a wrong number may not be recoverable.</p></div>
        <div className="grid grid-cols-2 gap-3"><button type="button" disabled={submitting} onClick={() => { setConfirmation(null); setRequestId(null); }} className="rounded-xl border px-4 py-3 font-medium">Cancel</button><button type="button" disabled={submitting || (confirmation === "data" && !purchasesAvailable)} onClick={confirmPurchase} className="rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground">{submitting ? "Processing…" : "Confirm & Pay"}</button></div>
      </div></div>}
    </div>
  );
}
