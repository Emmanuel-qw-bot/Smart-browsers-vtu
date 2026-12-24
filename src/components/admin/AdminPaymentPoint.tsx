import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getPaymentPointAdmin, releaseReviewedPaymentPointAccountRequest, retryHeldPaymentPointDeposit, savePaymentPointSettings, testPaymentPointConnection } from "@/lib/paymentpoint.functions";
import { formatNaira } from "@/lib/wallet";

const WEBHOOK_URL = "https://smartbrowsers.com.ng/api/public/paymentpoint-webhook";

export function AdminPaymentPoint() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["paymentpoint-admin"], queryFn: () => getPaymentPointAdmin() });
  const save = useServerFn(savePaymentPointSettings);
  const test = useServerFn(testPaymentPointConnection);
  const retryHeld = useServerFn(retryHeldPaymentPointDeposit);
  const releaseRequest = useServerFn(releaseReviewedPaymentPointAccountRequest);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);

  if (q.isLoading) return <div className="p-5 text-sm text-muted-foreground">Loading PaymentPoint settings…</div>;
  const d = q.data;
  if (q.error || !d || !d.ready) return <p className="rounded-xl border p-4 text-sm text-destructive">PaymentPoint settings unavailable. Run the PaymentPoint migration first.</p>;
  const bid = businessId ?? d.businessId;
  const on = enabled ?? d.enabled;
  const refresh = () => qc.invalidateQueries({ queryKey: ["paymentpoint-admin"] });

  async function onSave(e: React.FormEvent) {
    e.preventDefault(); setBusy("save");
    try {
      await save({ data: { businessId: bid, apiKey: apiKey || undefined, apiSecret: apiSecret || undefined, enabled: on } });
      setApiKey(""); setApiSecret(""); await refresh(); toast.success("PaymentPoint settings saved securely.");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Save failed"); } finally { setBusy(null); }
  }
  async function onTest() {
    setBusy("test");
    try { const result = await test(); toast.success(result.message); } catch (err) { toast.error(err instanceof Error ? err.message : "Credential check failed"); }
    finally { await refresh(); setBusy(null); }
  }
  async function onReleaseRequest(accountRequestId: string) {
    const confirmed = window.confirm("Only continue after PaymentPoint Support has confirmed that NO PalmPay account was provisioned for this request. Release it so the customer can retry?");
    if (!confirmed) return;
    setBusy("test");
    try {
      const result = await releaseRequest({ data: { accountRequestId, providerConfirmedNoAccount: true } });
      toast.success(result.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Request could not be released.");
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  async function onRetryHeld(transactionId: string) {
    setBusy("test");
    try {
      const result = await retryHeld({ data: { transactionId } });
      toast.success(result.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Held deposit could not be credited.");
    } finally {
      await refresh();
      setBusy(null);
    }
  }
  const badge = d.status === "connected" || d.status === "credentials_ready" ? "bg-emerald-100 text-emerald-800" : d.status === "error" || d.status === "account_review_required" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800";

  return (
    <div className="space-y-5">
      <form onSubmit={onSave} className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">PaymentPoint</h3>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge}`}>{d.status === "connected" ? "PalmPay account created" : d.status === "credentials_ready" ? "Credentials ready" : d.status === "error" ? "Credential error" : d.status === "account_review_required" ? "Account provisioning needs review" : d.status === "saved" ? "Saved — check credentials" : "Not configured"}</span>
        </div>
        {d.lastError && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{d.lastError}</p>}
        <label className="block text-sm font-medium">Business ID
          <input required value={bid} onChange={(e) => setBusinessId(e.target.value)} className="mt-1 w-full rounded-xl border bg-background p-3" autoComplete="off" />
        </label>
        <label className="block text-sm font-medium">API Key {d.hasApiKey && <span className="text-xs text-muted-foreground">(saved — leave blank to keep)</span>}
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="mt-1 w-full rounded-xl border bg-background p-3" autoComplete="off" />
        </label>
        <label className="block text-sm font-medium">Secret Key {d.hasApiSecret && <span className="text-xs text-muted-foreground">(saved — leave blank to keep)</span>}
          <input type="password" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} className="mt-1 w-full rounded-xl border bg-background p-3" autoComplete="off" />
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={on} onChange={(e) => setEnabled(e.target.checked)} /> Turn on automatic wallet funding for customers
        </label>
        <p className="text-xs text-muted-foreground">Enable this before your controlled small test transfer. When ON, verified PaymentPoint transfers appear as pending until each customer chooses Airtime & Services Wallet or Data Wallet. Keep it OFF to hold new transfers.</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy !== null} className="rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">{busy === "save" ? "Saving…" : "Save"}</button>
          <button type="button" onClick={onTest} disabled={busy !== null || !d.hasApiKey || !d.hasApiSecret} className="rounded-xl border px-4 py-3 font-semibold disabled:opacity-50">{busy === "test" ? "Checking…" : "Check credentials"}</button>
        </div>
        <div className="rounded-xl bg-muted p-3 text-sm">
          <p className="font-semibold">Funding method: PalmPay dynamic virtual accounts</p>
          <p className="mt-1 text-xs text-muted-foreground">Each customer selects BVN or NIN and enters a funding amount. The PalmPay account is amount-specific; the customer must transfer exactly the amount shown.</p>
          <p className="mt-3 font-semibold">Webhook URL — paste this in your PaymentPoint dashboard:</p>
          <p className="mt-1 break-all font-mono text-xs">{WEBHOOK_URL}</p>
        </div>
      </form>
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="font-bold">PalmPay account requests needing review</h3>
        {!d.accountRequests?.length ? <p className="mt-2 text-sm text-muted-foreground">No failed or unresolved PalmPay account requests.</p> : (
          <ul className="mt-3 divide-y text-sm">{d.accountRequests.map((request) => (
            <li key={request.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{request.status === "review_required" ? "Needs provider reconciliation" : "Failed / released"}</span>
                <span className="text-xs text-muted-foreground">₦{(Number(request.amount_kobo) / 100).toLocaleString("en-NG")} · {new Date(request.created_at).toLocaleString("en-NG")}</span>
              </div>
              <p className="break-all text-xs text-muted-foreground">Customer: {request.user_id} · Request: {request.id}</p>
              {request.provider_customer_id && <p className="break-all text-xs text-muted-foreground">PaymentPoint customer ID: {request.provider_customer_id}</p>}
              {request.last_error && <p className="break-words rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{request.last_error}</p>}
              {request.status === "review_required" && <button type="button" disabled={busy !== null} onClick={() => onReleaseRequest(request.id)} className="rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">Release for retry after provider confirms no account</button>}
            </li>
          ))}</ul>
        )}
      </section>
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="font-bold">Recent PaymentPoint deposits</h3>
        {!d.deposits.length ? <p className="mt-2 text-sm text-muted-foreground">No deposits yet.</p> : (
          <ul className="mt-3 divide-y text-sm">{d.deposits.map((x) => (
            <li key={x.provider_transaction_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 text-xs">{x.account_number} · {new Date(x.created_at).toLocaleString("en-NG")}</span>
              <span className="text-sm font-semibold">{formatNaira(x.credited_kobo)} · {x.status}{x.selected_wallet_type ? ` · ${x.selected_wallet_type === "data" ? "Data Wallet" : "Airtime & Services"}` : ""}</span>
              {x.status === "held" && <button type="button" disabled={busy !== null} onClick={() => onRetryHeld(x.provider_transaction_id)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">{busy === "test" ? "Retrying…" : "Retry credit"}</button>}
            </li>))}</ul>)}
      </section>
    </div>
  );
}
