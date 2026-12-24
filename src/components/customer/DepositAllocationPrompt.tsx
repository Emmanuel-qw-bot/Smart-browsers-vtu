import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { allocateMyPendingWalletDeposit, getMyPendingWalletAllocations } from "@/lib/paymentpoint.functions";
import { formatNaira } from "@/lib/wallet";

type PendingDeposit = {
  provider_transaction_id: string;
  amount_paid_kobo: number;
  credited_kobo: number;
  created_at: string;
};

export function DepositAllocationPrompt() {
  const queryClient = useQueryClient();
  const getPending = useServerFn(getMyPendingWalletAllocations);
  const allocate = useServerFn(allocateMyPendingWalletDeposit);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["paymentpoint", "pending-wallet-allocations"],
    queryFn: () => getPending(),
    refetchInterval: 10000,
    retry: false,
  });
  const deposits = (query.data ?? []) as PendingDeposit[];
  const pending = deposits.find((item) => !dismissed.includes(item.provider_transaction_id));
  if (!pending) return null;

  async function choose(walletType: "airtime" | "data") {
    if (!pending || busyId) return;
    setBusyId(pending.provider_transaction_id);
    try {
      await allocate({
        data: { transactionId: pending.provider_transaction_id, walletType },
      });
      toast.success(walletType === "data" ? "Deposit added to your Data Wallet." : "Deposit added to your Airtime & Services Wallet.");
      setDismissed((ids) => [...ids, pending.provider_transaction_id]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["paymentpoint", "pending-wallet-allocations"] }),
        queryClient.invalidateQueries({ queryKey: ["wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["data-wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["active-data-campaign"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not allocate this deposit.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55 p-3 sm:items-center">
      <section role="dialog" aria-modal="true" aria-labelledby="deposit-allocation-title" className="w-full max-w-md rounded-3xl border bg-card p-5 text-card-foreground shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">Transfer confirmed</p>
        <h2 id="deposit-allocation-title" className="mt-1 text-xl font-bold">Where should we add your funds?</h2>
        <p className="mt-2 text-sm text-muted-foreground">Your transfer of {formatNaira(pending.amount_paid_kobo)} is confirmed. After the 0.5% funding charge, {formatNaira(pending.credited_kobo)} is ready to allocate.</p>
        <div className="mt-4 grid gap-3">
          <button type="button" disabled={!!busyId} onClick={() => void choose("airtime")} className="rounded-2xl border p-4 text-left transition hover:border-primary hover:bg-primary/5 disabled:opacity-50">
            <span className="block font-semibold">Airtime &amp; Services Wallet</span>
            <span className="mt-1 block text-xs text-muted-foreground">For airtime and other supported services.</span>
          </button>
          <button type="button" disabled={!!busyId} onClick={() => void choose("data")} className="rounded-2xl border border-emerald-300 p-4 text-left transition hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-900 dark:hover:bg-emerald-950/40">
            <span className="block font-semibold">Data Wallet</span>
            <span className="mt-1 block text-xs text-muted-foreground">Reserved for data purchases and Data Flash Sale offers.</span>
          </button>
        </div>
        <button type="button" disabled={!!busyId} onClick={() => setDismissed((ids) => [...ids, pending.provider_transaction_id])} className="mt-4 w-full rounded-xl py-2 text-sm text-muted-foreground underline underline-offset-4 disabled:opacity-50">
          Choose later
        </button>
        {busyId && <p className="mt-2 text-center text-xs text-muted-foreground">Allocating your deposit securely…</p>}
      </section>
    </div>
  );
}
