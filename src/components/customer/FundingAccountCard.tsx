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
  const autoCreateStarted = useRef(false);

  useEffect(() => {
    if (!q.data?.live || q.data.account || busy || autoCreateStarted.current) return;
    autoCreateStarted.current = true;
    setBusy(true);
    void create()
      .then(async () => {
        await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      })
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : "Could not create your funding account.");
      })
      .finally(() => setBusy(false));
  }, [q.data?.live, q.data?.account, busy, create, qc]);

  if (q.isLoading) {
    return <section className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">Checking your bank transfer account…</p></section>;
  }
  if (q.error || !q.data) {
    return (
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="font-bold">Bank transfer funding</h3>
        <p className="mt-1 text-sm text-muted-foreground">We couldn't check your dedicated account right now. Please refresh the page.</p>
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
          {q.data.live
            ? <p className="text-xs text-emerald-700">Automatic wallet credit is enabled.</p>
            : <p className="text-xs text-amber-700">Your account exists, but automatic wallet credit is currently disabled. Do not transfer until Smart Browsers enables it.</p>}
          <p>{a.bankName} · {a.accountName}</p>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(a.accountNumber); toast.success("Account number copied"); }} className="mt-2 rounded-xl border px-3 py-2 text-sm font-semibold">Copy account number</button>
        </div>
      ) : (
        <p className="mt-2 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
          {busy ? "Creating your personal account…" : !q.data.hasCredentials ? "PaymentPoint credentials are not fully configured by the administrator yet." : !q.data.enabled ? "Automatic wallet funding has not been enabled by the administrator yet." : "Your personal account is being prepared. Refresh shortly if it does not appear."}
        </p>
      )}
    </section>
  );
}
