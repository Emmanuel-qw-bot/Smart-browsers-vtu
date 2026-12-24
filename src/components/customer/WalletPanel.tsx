import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, Plus } from "lucide-react";
import { toast } from "sonner";
import { CATEGORY_LABELS, formatNaira, myDataWalletQuery, myTransactionsQuery, myWalletQuery } from "@/lib/wallet";
import { getMyFundingAccount } from "@/lib/paymentpoint.functions";

export function BalanceCard({ showFund = true }: { showFund?: boolean }) {
  const { data, isLoading, error } = useQuery(myWalletQuery);
  const getFundingAccount = useServerFn(getMyFundingAccount);
  const { data: fundingData } = useQuery({
    queryKey: ["my-funding-account"],
    queryFn: () => getFundingAccount(),
    retry: false,
    refetchInterval: 10000,
  });
  const [visible, setVisible] = useState(false);
  const balanceText = isLoading ? "…" : error ? "₦ —" : formatNaira(data ?? 0);
  const fundingAccount = fundingData?.account;
  const accountIssued = fundingAccount?.status === "issued" && !!fundingAccount.accountNumber;

  async function copyAccountNumber() {
    if (!fundingAccount?.accountNumber) return;
    try {
      await navigator.clipboard.writeText(fundingAccount.accountNumber);
      toast.success("Account number copied");
    } catch {
      toast.error("Could not copy the number. Please copy it manually.");
    }
  }

  return (
    <div className="relative overflow-hidden rounded-3xl bg-brand p-4 text-primary-foreground shadow-brand">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm opacity-85">Airtime &amp; Services Wallet</p>
        <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? "Hide wallet balance" : "Show wallet balance"} aria-pressed={visible} className="rounded-lg p-2 hover:bg-white/10">
          {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      <p className="mt-0.5 font-display text-2xl font-bold">{visible ? balanceText : "****"}</p>
      <p className="mt-0.5 text-xs opacity-75">Wallet funds can't be withdrawn.</p>
      {accountIssued ? (
        <div className="mt-2 rounded-xl bg-white/10 px-3 py-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 opacity-80">Account number:</span>
              <span className="truncate font-mono text-sm font-bold tracking-wide">{fundingAccount.accountNumber}</span>
            </div>
            <button type="button" onClick={copyAccountNumber} className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 font-semibold hover:bg-white/10" aria-label="Copy account number">
              <Copy className="size-3.5" /> Copy
            </button>
          </div>
          <p className="mt-1"><span className="opacity-80">Bank name:</span> {fundingAccount.bankName || "PalmPay"}</p>
          <p className="mt-0.5 break-words"><span className="opacity-80">Account name:</span> {fundingAccount.accountName || "—"}</p>
          <p className="mt-0.5 opacity-90">Charges: 0.5% flat</p>
        </div>
      ) : showFund ? (
        <Link to="/app/$section" params={{ section: "wallet" }} className="mt-3 inline-block rounded-xl bg-card px-4 py-2 text-sm font-semibold text-primary-deep"><Plus className="mr-1 inline size-4" aria-hidden="true" />Fund wallet</Link>
      ) : null}
    </div>
  );
}

export function TransactionList({ limit }: { limit: number }) {
  const { data, isLoading, error } = useQuery(myTransactionsQuery(limit));
  if (isLoading) return <div className="h-32 animate-pulse rounded-2xl bg-card" />;
  if (error) return <p className="rounded-2xl bg-card p-6 text-sm text-destructive">Couldn't load transactions.</p>;
  if (!data?.length) return <p className="rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground shadow-soft">No wallet transactions yet.</p>;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-2xl bg-card shadow-soft">
        {data.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{t.description}</p>
              <p className="text-xs text-muted-foreground">{t.wallet_type === "data" ? "Data Wallet" : "Airtime & Services Wallet"} · {CATEGORY_LABELS[t.category]} · {new Date(t.created_at).toLocaleString("en-NG")}</p>
            </div>
            <div className="text-right">
              <p className={`text-sm font-semibold ${t.amount_kobo < 0 ? "text-destructive" : "text-primary"}`}>{t.amount_kobo > 0 ? "+" : ""}{formatNaira(t.amount_kobo)}</p>
              <p className="text-[11px] text-muted-foreground">Bal {formatNaira(t.balance_after_kobo)}</p>
            </div>
          </li>
        ))}
      </ul>
      {limit <= 2 && <div className="text-right"><Link to="/app/$section" params={{ section: "transactions" }} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">See all transactions</Link></div>}
    </div>
  );
}

export function DataWalletCard() {
  const { data, isLoading, error } = useQuery(myDataWalletQuery);
  const [visible, setVisible] = useState(false);
  const balanceText = isLoading ? "…" : error ? "₦ —" : formatNaira(data ?? 0);
  return (
    <div className="relative overflow-hidden rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 p-4 text-emerald-950 shadow-soft dark:border-emerald-900 dark:from-emerald-950/50 dark:to-teal-950/40 dark:text-emerald-50">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">Data Wallet</p>
        <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? "Hide Data Wallet balance" : "Show Data Wallet balance"} aria-pressed={visible} className="rounded-lg p-2 hover:bg-emerald-900/10 dark:hover:bg-white/10">
          {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      <p className="mt-0.5 font-display text-2xl font-bold">{visible ? balanceText : "****"}</p>
      <p className="mt-1 text-xs opacity-75">For data purchases only. Airtime and other services cannot use this balance.</p>
    </div>
  );
}

export function WalletPanel() {
  return <div className="grid gap-3 sm:grid-cols-2"><BalanceCard showFund={false} /><DataWalletCard /></div>;
}
