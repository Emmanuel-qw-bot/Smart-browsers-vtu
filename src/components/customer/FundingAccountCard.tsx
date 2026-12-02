import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

export function FundingAccountCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-funding-account"], queryFn: () => getMyFundingAccount(), retry: false });
  const create = useServerFn(createMyFundingAccount);
  const [busy, setBusy] = useState(false);
  if (q.isLoading || q.error || !q.data?.live) return null;
  const a = q.data.account;
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="font-bold">Fund with bank transfer</h3>
      {a ? (
        <div className="mt-2 space-y-1 text-sm">
          <p>Transfer any amount to your personal account below. Your wallet is credited automatically.</p>
          <p className="font-mono text-2xl font-bold tracking-wider">{a.accountNumber}</p>
          <p>{a.bankName} · {a.accountName}</p>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(a.accountNumber); toast.success("Account number copied"); }} className="mt-2 rounded-xl border px-3 py-2 text-sm font-semibold">Copy account number</button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await create(); await qc.invalidateQueries({ queryKey: ["my-funding-account"] }); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); } }}
          className="mt-3 rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Creating…" : "Get my funding account number"}</button>
      )}
    </section>
  );
}
