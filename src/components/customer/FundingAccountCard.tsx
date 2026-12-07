import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

type IdentityType = "bvn" | "nin";

export function FundingAccountCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-funding-account"], queryFn: () => getMyFundingAccount(), retry: false, refetchInterval: 10000 });
  const create = useServerFn(createMyFundingAccount);
  const [idType, setIdType] = useState<IdentityType>("nin");
  const [idNumber, setIdNumber] = useState("");
  const [showIdentityNumber, setShowIdentityNumber] = useState(false);
  const [identityConsent, setIdentityConsent] = useState(false);
    const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const [showKycForm, setShowKycForm] = useState(false);

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const cleanId = idNumber.replace(/\D/g, "");
    if (!identityConsent) { setCreationError("Authorize PaymentPoint to verify your own BVN/NIN."); return; }
    if (!/^\d{11}$/.test(cleanId)) { setCreationError(`Enter your own valid 11-digit ${idType.toUpperCase()}.`); return; }
    submitting.current = true;
    setBusy(true);
    setCreationError(null);
    try {
      const request = create({ data: { idType, idNumber: cleanId, identityConsent } });
      setIdNumber("");
      await request;
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      const refreshed = await q.refetch();
      if (!refreshed.data?.account?.accountNumber || refreshed.data.account.status !== "issued") {
        throw new Error("The account details could not be loaded. Refresh or contact support before transferring.");
      }
      toast.success("Your permanent PalmPay funding account is ready.");
    } catch (error) {
      const message = error instanceof Error && error.message.includes("KYC_REQUIRED")
        ? "Verification is needed. Please use your own BVN or NIN only if you meet PaymentPoint's eligibility requirements."
        : "Failed to create virtual account details. Please try again shortly or contact support.";
      setCreationError(message);
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      await q.refetch();
      toast.error(message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function handleInstantGenerate() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setCreationError(null);
    try {
      await create({ data: {} });
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      const refreshed = await q.refetch();
      if (!refreshed.data?.account?.accountNumber || refreshed.data.account.status !== "issued") {
        throw new Error("Account was not returned. Please try the BVN/NIN verification option.");
      }
      toast.success("Your permanent PalmPay account is ready!");
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "";
      const message = rawMessage.includes("KYC_REQUIRED")
        ? "KYC_REQUIRED"
        : "Failed to create virtual account details. Please try again shortly or contact support.";
      if (message === "KYC_REQUIRED") {
        setShowKycForm(true);
        toast.info("Verification is needed. Please use the BVN/NIN option if you are eligible.");
      } else {
        setCreationError("Failed to create virtual account details. Please try again shortly or contact support.");
        toast.error("Failed to create virtual account details. Please try again shortly or contact support.");
      }
      await qc.invalidateQueries({ queryKey: ["my-funding-account"] });
      await q.refetch();
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function copyAccount(number: string) {
    try { await navigator.clipboard.writeText(number); toast.success("Account number copied"); }
    catch { toast.error("Could not copy the number. Select and copy it manually."); }
  }

  if (q.isLoading) return <section className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">Checking your bank transfer funding…</p></section>;
  if (q.error || !q.data) return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="font-bold">Fund with bank transfer</h3>
      <p className="mt-1 break-words text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Could not load your funding account."}</p>
      <Button type="button" variant="outline" onClick={() => q.refetch()} className="mt-3"><RefreshCw />Try again</Button>
    </section>
  );

  const account = q.data.account;
  const retryAllowed = q.data.retryAllowed;
  const activeAccount = account && ["creating", "issued", "review_required"].includes(account.status) && !retryAllowed;
  const canCreate = !activeAccount && q.data.hasCredentials && q.data.enabled;
  
  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Fund with bank transfer</h3>
        <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">PalmPay</span>
      </div>
      {account?.status === "issued" && account.accountNumber && (
        <div className="mt-3 space-y-2 border-t pt-4">
          <p className="text-sm font-semibold text-primary">Your permanent {account.bankName} account is ready</p>
          <p className="select-all font-mono text-2xl font-extrabold">{account.accountNumber}</p>
          <p className="break-words text-sm">{account.accountName} · {account.bankName}</p>
          <p className="text-sm text-muted-foreground">Transfer any amount to this account anytime to fund your wallet.</p>
          <p className={`text-xs font-semibold ${q.data.enabled ? "text-primary" : "text-destructive"}`}>{q.data.enabled ? "Wallet credit follows a verified payment confirmation." : "Funding is currently off. Do not transfer yet."}</p>
          <Button type="button" variant="outline" onClick={() => copyAccount(account.accountNumber ?? "")}><Copy />1-Tap Copy</Button>
        </div>
      )}
      {account?.status === "creating" && <p role="status" className="mt-3 text-sm text-muted-foreground">Your account request is processing. Please wait before requesting another.</p>}
      {account?.status === "review_required" && !retryAllowed && <div role="status" className="mt-3 space-y-1 text-sm"><p className="font-semibold">PaymentPoint has not confirmed your account.</p><p className="text-muted-foreground">Contact Smart Browsers support before retrying. Do not transfer money yet.</p></div>}
      {(account?.status === "failed" || retryAllowed) && !creationError && <p role="status" className="mt-3 text-sm text-muted-foreground">The previous request was rejected without an account number. You can try again below.</p>}
      {account?.status === "paid" && <p className="mt-3 text-sm text-primary">Your previous deposit was confirmed. Generate a new account for your next deposit.</p>}
      {!q.data.enabled && <p className="mt-3 text-sm text-destructive">Bank transfer funding is currently disabled. Please contact support.</p>}
      {!activeAccount && !showKycForm && (
        <div className="mt-4 space-y-3">
          {!q.data.hasCredentials && <p className="text-sm text-destructive">Bank transfer funding has not been configured yet.</p>}
          <Button type="button" onClick={handleInstantGenerate} disabled={busy || !canCreate} className="h-auto min-h-11 w-full whitespace-normal py-3">
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Generating your account…" : "Generate My Dedicated PalmPay Account"}
          </Button>
          <p className="text-xs text-muted-foreground">We'll first try to generate your dedicated account without asking for BVN/NIN. If PaymentPoint requires verification, the secure verification form will appear.</p>
        </div>
      )}
      {!activeAccount && showKycForm && (
        <form onSubmit={createAccount} className="mt-4 space-y-3">
          <fieldset disabled={busy}>
            <legend className="mb-2 text-sm font-semibold">Verify with</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["bvn", "nin"] as const).map((type) => <Button key={type} type="button" variant={idType === type ? "secondary" : "outline"} aria-pressed={idType === type} onClick={() => { setIdType(type); setIdNumber(""); setIdentityConsent(false); setCreationError(null); }}>{type.toUpperCase()}</Button>)}
            </div>
          </fieldset>
          <label className="block text-sm font-semibold">Your {idType.toUpperCase()} (11 digits)
            <span className="relative mt-1.5 block">
              <input type={showIdentityNumber ? "text" : "password"} inputMode="numeric" autoComplete="off" maxLength={11} value={idNumber} disabled={busy} onChange={(e) => { setIdNumber(e.target.value.replace(/\D/g, "").slice(0, 11)); setCreationError(null); }} className="w-full rounded-xl border bg-background px-3 py-3 pr-12 text-base" required />
              <button type="button" onClick={() => setShowIdentityNumber((visible) => !visible)} disabled={busy} aria-label={showIdentityNumber ? "Hide identity number" : "Show identity number"} aria-pressed={showIdentityNumber} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {showIdentityNumber ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </span>
          </label>
          <p className="text-xs leading-relaxed text-muted-foreground">Only provide your own BVN/NIN if PaymentPoint confirms you are eligible to complete this verification. Do not use another person’s identity details. Smart Browsers does not save the raw number.</p>
          <label className="flex items-start gap-2 text-xs leading-relaxed">
            <input type="checkbox" checked={identityConsent} disabled={busy} onChange={(e) => setIdentityConsent(e.target.checked)} className="mt-0.5" />
            <span>I authorize PaymentPoint to verify my own BVN/NIN for this account request.</span>
          </label>
          {!q.data.hasCredentials && <p className="text-sm text-destructive">Bank transfer funding has not been configured yet.</p>}
          <Button type="submit" disabled={busy || !canCreate || !identityConsent || idNumber.length !== 11} className="h-auto min-h-11 w-full whitespace-normal py-3">{busy && <Loader2 className="animate-spin" />}{busy ? "Creating PalmPay account…" : "Continue with BVN/NIN Verification"}</Button>
          <p className="text-xs text-muted-foreground">Your permanent account can receive transfers whenever you need to fund your wallet.</p>
        </form>
      )}
      {showKycForm && !busy && <Button type="button" variant="ghost" className="mt-2 w-full" onClick={() => { setShowKycForm(false); setCreationError(null); }}>Back to instant generation</Button>}
      {creationError && <div role="alert" className="mt-3 border-l-2 border-destructive pl-3 text-sm text-destructive"><p className="font-semibold">Account request not completed</p><p className="mt-1 break-words">{creationError}</p></div>}
    </section>
  );
}
