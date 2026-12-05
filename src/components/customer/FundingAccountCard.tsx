import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

export function FundingAccountCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-funding-account"], queryFn: () => getMyFundingAccount(), retry: false });
  const create = useServerFn(createMyFundingAccount);
  const [busy, setBusy] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const autoCreateStarted = useRef(false);

  async function createAccount() {
    setBusy(true);
    setCreationError(null);
    try {
      await create();
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      const refreshed = await q.refetch();
      if (!refreshed.data?.account) {
        throw new Error("PaymentPoint returned success, but the account was not found in Smart Browsers' saved accounts.");
      }
      toast.success("Your virtual account is ready.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown account creation error.";
      setCreationError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!q.data?.live || q.data.account || busy || autoCreateStarted.current) return;
    autoCreateStarted.current = true;
    void createAccount();
  }, [q.data?.live, q.data?.account, busy]);

  if (q.isLoading) {
    return <section className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">Checking your bank transfer account…</p></section>;
  }
  if (q.error || !q.data) {
    return (
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="font-bold">Bank transfer funding</h3>
        <p className="mt-1 text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Could not load your funding account."}</p>
        <button type="button" onClick={() => q.refetch()} className="mt-3 rounded-xl border px-4 py-2 text-sm font-semibold">Try again</button>
      </section>
    );
  }

  const a = q.data.account;
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="font-bold">Fund with bank transfer</h3>
      {a ? (
        <div className="mt-2 space-y-1 text-sm">
          <p>Transfer to your personal account below.</p>
          <p className="font-mono text-2xl font-bold tracking-wider">{a.accountNumber}</p>
          {q.data.enabled
            ? <p className="text-xs text-emerald-700">Automatic wallet credit is enabled.</p>
            : <p className="text-xs text-amber-700">Your account exists, but automatic wallet credit is disabled. Do not transfer yet.</p>}
          <p>{a.bankName} · {a.accountName}</p>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(a.accountNumber); toast.success("Account number copied"); }} className="mt-2 rounded-xl border px-3 py-2 text-sm font-semibold">Copy account number</button>
        </div>
      ) : (
        <div className="mt-2 space-y-3">
          <p className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            {busy
              ? "Requesting your personal virtual account from PaymentPoint…"
              : !q.data.hasCredentials
                ? "PaymentPoint credentials are not fully configured. Please contact the administrator."
                : !q.data.live
                  ? "PaymentPoint has not passed its admin connection test yet."
                  : "Your personal account has not been created yet."}
          </p>
          {creationError && <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"><p className="font-semibold">Account creation failed</p><p className="mt-1 break-words">{creationError}</p></div>}
          <button type="button" onClick={() => void createAccount()} disabled={busy || !q.data.live} className="rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {busy ? "Please wait…" : "Retry account creation"}
          </button>
        </div>
      )}
    </section>
  );
}
