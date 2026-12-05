import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

type IdentityType = "bvn" | "nin";

export function FundingAccountCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["my-funding-account"],
    queryFn: () => getMyFundingAccount(),
    retry: false,
    refetchInterval: 10000,
  });
  const create = useServerFn(createMyFundingAccount);
  const [idType, setIdType] = useState<IdentityType>("nin");
  const [idNumber, setIdNumber] = useState("");
  const [identityConsent, setIdentityConsent] = useState(false);
  const [amount, setAmount] = useState("5000");
  const [busy, setBusy] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const cleanId = idNumber.replace(/\D/g, "");
    const amountNaira = Number(amount);
    if (!identityConsent) {
      setCreationError("Confirm that this is your own identity and that PaymentPoint may verify it.");
      return;
    }
    if (!/^\d{11}$/.test(cleanId)) {
      setCreationError(`Enter your own valid 11-digit ${idType.toUpperCase()}.`);
      return;
    }
    if (!Number.isSafeInteger(amountNaira) || amountNaira <= 0 || amountNaira > 10_000_000) {
      setCreationError("Enter a valid whole-naira amount.");
      return;
    }

    setBusy(true);
    setCreationError(null);
    // Clear the raw identifier from component state immediately after building the server request.
    const request = create({ data: { idType, idNumber: cleanId, amountNaira, identityConsent } });
    setIdNumber("");
    try {
      await request;
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      const refreshed = await q.refetch();
      if (!refreshed.data?.account?.accountNumber || refreshed.data.account.status !== "issued") {
        throw new Error("PaymentPoint did not return a saved, usable OPay account. Check the request status or contact support.");
      }
      toast.success("Your OPay funding account is ready.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown account creation error.";
      setCreationError(message);
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      await q.refetch();
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  if (q.isLoading) {
    return <section className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">Checking your bank transfer funding…</p></section>;
  }
  if (q.error || !q.data) {
    return (
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="font-bold">Fund with bank transfer</h3>
        <p className="mt-1 text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Could not load your funding account."}</p>
        <button type="button" onClick={() => q.refetch()} className="mt-3 rounded-xl border px-4 py-2 text-sm font-semibold">Try again</button>
      </section>
    );
  }

  const account = q.data.account;
  const activeAccount = account && ["creating", "issued", "review_required"].includes(account.status);
  const canCreate = !activeAccount && q.data.live && q.data.hasCredentials;

  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Fund with bank transfer</h3>
        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">OPay</span>
      </div>

      {account?.status === "issued" && account.accountNumber && (
        <div className="mt-3 space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-sm font-semibold text-emerald-900">{account.accountType === "dynamic" ? "Your OPay dynamic account is ready" : "Your dedicated bank account is ready"}</p>
          <p className="font-mono text-2xl font-extrabold tracking-wider text-emerald-950">{account.accountNumber}</p>
          <p className="text-sm text-emerald-900">{account.accountName} · {account.bankName}</p>
          {account.amountKobo > 0 && <p className="text-lg font-extrabold text-emerald-950">Transfer exactly ₦{(account.amountKobo / 100).toLocaleString("en-NG")}</p>}
          {account.accountType === "dynamic" && <p className="text-xs text-emerald-900">This is an amount-specific, one-time account. Transfer the exact amount shown. Do not send a different amount.</p>}
          {q.data.enabled
            ? <p className="text-xs font-semibold text-emerald-800">Automatic wallet credit is enabled. Your wallet will be credited after the verified PaymentPoint webhook confirms payment.</p>
            : <p className="text-xs font-semibold text-amber-800">Automatic wallet credit is currently OFF. Do not transfer until Smart Browsers enables funding.</p>}
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(account.accountNumber ?? ""); toast.success("Account number copied"); }} className="mt-1 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-900">Copy account number</button>
          <p className="text-xs text-muted-foreground">Request created {new Date(account.createdAt).toLocaleString("en-NG")}</p>
        </div>
      )}

      {account?.status === "creating" && (
        <p className="mt-3 rounded-xl bg-muted p-3 text-sm">Your OPay account request is processing. This page checks its status automatically. Please do not submit another request.</p>
      )}
      {account?.status === "review_required" && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Your request is on hold for review.</p><p className="mt-1">PaymentPoint may have created your customer record, but it did not confirm an OPay account. We have blocked another request to prevent duplicates. Please contact Smart Browsers support; do not transfer money or submit another request yet.</p>{account.lastError && <p className="mt-2 break-words text-xs">{account.lastError}</p>}</div>
      )}
      {account?.status === "paid" && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <p className="font-semibold">Your previous OPay funding account has been paid.</p>
          <p className="mt-1">You can generate another amount-specific account for your next wallet deposit.</p>
        </div>
      )}
      {account?.status === "issued" && !account.accountNumber && (
        <p className="mt-3 rounded-xl bg-muted p-3 text-sm">The provider account details are being saved. Refresh shortly.</p>
      )}

      {!activeAccount && (
        <form onSubmit={createAccount} className="mt-4 space-y-3">
          <div>
            <p className="mb-2 text-sm font-semibold">Choose your identity type</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setIdType("bvn"); setIdNumber(""); setIdentityConsent(false); setCreationError(null); }} aria-pressed={idType === "bvn"} className={`rounded-xl border px-3 py-3 text-sm font-semibold ${idType === "bvn" ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>BVN</button>
              <button type="button" onClick={() => { setIdType("nin"); setIdNumber(""); setIdentityConsent(false); setCreationError(null); }} aria-pressed={idType === "nin"} className={`rounded-xl border px-3 py-3 text-sm font-semibold ${idType === "nin" ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>NIN</button>
            </div>
          </div>
          <label className="block text-sm font-semibold">
            Your {idType.toUpperCase()} (11 digits)
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={11}
              value={idNumber}
              onChange={(e) => { setIdNumber(e.target.value.replace(/\D/g, "").slice(0, 11)); setCreationError(null); }}
              placeholder={`Enter your 11-digit ${idType.toUpperCase()}`}
              className="mt-1.5 w-full rounded-xl border bg-background px-3 py-3 text-base"
              required
            />
          </label>
          <label className="block text-sm font-semibold">
            Amount you want to add to your wallet (₦)
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={10000000}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1.5 w-full rounded-xl border bg-background px-3 py-3 text-base"
              required
            />
          </label>
          <div className="rounded-xl bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
            PaymentPoint receives your BVN/NIN to verify your identity and create the OPay account. Smart Browsers does not save the raw number; it stores a keyed fingerprint to prevent the same identifier being linked to another account. Use only your own identity. Under current CBN rules, BVN enrolment is for adults aged 18 and above. Customers under 18 must follow PaymentPoint's and the account provider's approved minor/guardian onboarding requirements; a NIN alone does not guarantee eligibility. PaymentPoint processes the identifier under its own privacy and retention terms.
          </div>
          <label className="flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed">
            <input type="checkbox" checked={identityConsent} onChange={(e) => setIdentityConsent(e.target.checked)} className="mt-0.5" />
            <span>I confirm this is my own BVN/NIN and authorize PaymentPoint to receive and verify it for this OPay account request.</span>
          </label>
          {creationError && <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"><p className="font-semibold">Account request failed</p><p className="mt-1 break-words">{creationError}</p></div>}
          {!q.data.hasCredentials && <p className="text-sm text-amber-800">PaymentPoint credentials have not been configured by the administrator.</p>}
          <button type="submit" disabled={busy || !canCreate || !identityConsent || idNumber.length !== 11 || !Number.isSafeInteger(Number(amount)) || Number(amount) <= 0} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">
            {busy ? "Creating OPay account…" : "Generate OPay funding account"}
          </button>
          <p className="text-xs text-muted-foreground">Each OPay account is one-time and amount-specific. A new account is generated for each separate deposit.</p>
        </form>
      )}
    </section>
  );
}
