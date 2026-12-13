import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Gift, Loader2, RefreshCw, ShieldCheck, Sparkles, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { claimWelcomeAirtime, getWelcomeAirtimeStatus } from "@/lib/welcome-airtime.functions";

type Network = "MTN" | "Glo" | "Airtel" | "9mobile";
type DeliveryStatus = "successful" | "pending" | "uncertain" | "failed";

export function WelcomeAirtimeModal() {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ["welcome-airtime-status"],
    queryFn: () => getWelcomeAirtimeStatus(),
    retry: false,
    refetchInterval: 20_000,
  });
  const claimGift = useServerFn(claimWelcomeAirtime);
  const [open, setOpen] = useState(false);
  const [network, setNetwork] = useState<Network>("MTN");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [deliveryResult, setDeliveryResult] = useState<{ status: DeliveryStatus; message: string } | null>(null);

  const status = statusQuery.data;
  const eligible = !!status?.hasVerifiedFundingAccount;
  const activeClaim = status?.claim;

  useEffect(() => {
    if (!activeClaim) return;
    const messages: Record<DeliveryStatus, string> = {
      successful: "Your free ₦100 airtime has been delivered.",
      pending: "Your airtime request is processing. Your slot remains reserved.",
      uncertain: "Verifying delivery with the provider. Your slot remains reserved; please do not retry.",
      failed: "Delivery failed. Your promotional slot has been released so you can try again.",
    };
    setDeliveryResult((current) => {
      if (!current && activeClaim.status === "failed") return null;
      if (current || ["successful", "pending", "uncertain", "failed"].includes(activeClaim.status)) {
        return { status: activeClaim.status, message: messages[activeClaim.status] };
      }
      return current;
    });
    if (activeClaim.status === "successful") localStorage.setItem("sbr_welcome_bonus_completed", "true");
  }, [activeClaim?.status, activeClaim?.createdAt]);

  useEffect(() => {
    if (!status) return;
    const unresolved = activeClaim?.status === "pending" || activeClaim?.status === "uncertain";
    if (status.remainingSlots <= 0 && !unresolved) return;
    if (activeClaim?.status === "successful" || localStorage.getItem("sbr_welcome_bonus_completed")) return;
    if (sessionStorage.getItem("sbr_welcome_bonus_session_dismissed")) return;
    const timer = window.setTimeout(() => setOpen(true), 1000);
    return () => window.clearTimeout(timer);
  }, [status, activeClaim?.status]);

  useEffect(() => {
    const onAccountCreated = () => {
      sessionStorage.removeItem("sbr_welcome_bonus_session_dismissed");
      void queryClient.invalidateQueries({ queryKey: ["welcome-airtime-status"] });
      setOpen(true);
    };
    window.addEventListener("sbr:funding-account-created", onAccountCreated);
    return () => window.removeEventListener("sbr:funding-account-created", onAccountCreated);
  }, [queryClient]);

  function closeModal() {
    sessionStorage.setItem("sbr_welcome_bonus_session_dismissed", "true");
    setOpen(false);
  }

  async function submitClaim(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !phone.trim()) return;
    setBusy(true);
    setDeliveryResult(null);
    try {
      const result = await claimGift({ data: { networkName: network, phone } });
      setDeliveryResult({ status: result.status, message: result.message });
      await queryClient.invalidateQueries({ queryKey: ["welcome-airtime-status"] });
      if (result.status === "successful") localStorage.setItem("sbr_welcome_bonus_completed", "true");
    } catch (error) {
      setDeliveryResult({
        status: "failed",
        message: error instanceof Error ? error.message : "We could not process your welcome gift. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const hasUnresolvedClaim = activeClaim?.status === "pending" || activeClaim?.status === "uncertain";
  if (!open || !status || (status.remainingSlots <= 0 && !deliveryResult && !hasUnresolvedClaim)) return null;
  if (activeClaim?.status === "successful" || localStorage.getItem("sbr_welcome_bonus_completed")) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="welcome-airtime-title"
        className="relative my-auto w-full max-w-sm overflow-hidden rounded-3xl border border-emerald-500/30 bg-card p-5 shadow-2xl animate-in fade-in zoom-in-95 duration-200 sm:max-w-md sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-16 size-36 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 size-36 rounded-full bg-amber-500/10 blur-3xl" />
        <button type="button" onClick={closeModal} aria-label="Close welcome airtime gift"
          className="absolute right-4 top-4 rounded-full p-1.5 text-muted-foreground hover:bg-muted"><X className="size-5" /></button>

        <div className="relative text-center">
          {deliveryResult ? (
            <div className="space-y-4 py-2 text-center animate-in fade-in zoom-in-95 duration-200">
              {deliveryResult.status === "successful" && <>
                <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-500/20 text-emerald-500"><CheckCircle2 className="size-8" /></div>
                <h3 id="welcome-airtime-title" className="text-lg font-black text-foreground sm:text-xl">₦100 Airtime Delivered! 🎉</h3>
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">{deliveryResult.message}</div>
                <p className="text-xs text-muted-foreground">Sent to {activeClaim?.network ?? network} ({activeClaim?.phone ?? phone}). Check your balance or SMS alert.</p>
                <Button onClick={closeModal} className="w-full bg-emerald-600 font-bold text-white hover:bg-emerald-700">Awesome, Thanks!</Button>
              </>}
              {(deliveryResult.status === "pending" || deliveryResult.status === "uncertain") && <>
                <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-500/20 text-amber-500"><Clock className="size-8" /></div>
                <h3 id="welcome-airtime-title" className="text-lg font-black text-foreground sm:text-xl">Processing Delivery…</h3>
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs font-medium text-amber-700 dark:text-amber-300">{deliveryResult.message}</div>
                <p className="text-xs text-muted-foreground">Your slot remains reserved while the provider confirms delivery.</p>
                <Button onClick={closeModal} className="w-full bg-amber-600 font-bold text-white hover:bg-amber-700">I Understand</Button>
              </>}
              {deliveryResult.status === "failed" && <>
                <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-rose-500/20 text-rose-500"><XCircle className="size-8" /></div>
                <h3 id="welcome-airtime-title" className="text-lg font-black text-foreground sm:text-xl">Delivery Could Not Complete</h3>
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">{deliveryResult.message}</div>
                <p className="text-xs text-muted-foreground">Your promotional slot has been released. Please check your phone number and try again.</p>
                <Button onClick={() => setDeliveryResult(null)} variant="outline" className="w-full"><RefreshCw className="mr-2 size-4" /> Try Again</Button>
              </>}
            </div>
          ) : <>
            <div className="relative mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-lg shadow-emerald-500/25">
              <Gift className="size-7" /><span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-amber-400 text-black"><Sparkles className="size-2.5" /></span>
            </div>
            <h3 id="welcome-airtime-title" className="text-lg font-bold tracking-tight text-foreground sm:text-xl">{eligible ? "Claim Your Free ₦100 Airtime 🎉" : "Free ₦100 Airtime Welcome Gift! 🎉"}</h3>
            {eligible ? <>
              <p className="mt-1.5 text-xs text-muted-foreground">Your verified PalmPay funding account qualifies. Choose your network and number to receive the airtime.</p>
              <div className="my-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">⚡ {status.remainingSlots} of {status.totalSlots} slots remaining</div>
              <form onSubmit={submitClaim} className="space-y-3 text-left">
                <label className="block text-xs font-semibold">Network
                  <select value={network} onChange={(e) => setNetwork(e.target.value as Network)} disabled={busy} className="mt-1 w-full rounded-xl border bg-background px-3 py-2 text-sm">
                    <option value="MTN">MTN</option><option value="Airtel">Airtel</option><option value="Glo">Glo</option><option value="9mobile">9mobile</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold">Recipient phone number
                  <input type="tel" inputMode="tel" placeholder="08012345678" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={busy} required minLength={10} maxLength={20} className="mt-1 w-full rounded-xl border bg-background px-3 py-2 text-sm" />
                </label>
                <Button type="submit" disabled={busy || !phone.trim()} className="h-11 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-sm font-semibold text-white hover:from-emerald-700 hover:to-teal-700">
                  {busy ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing Gift…</> : <>Send ₦100 Airtime <ArrowRight className="ml-1.5 size-4" /></>}
                </Button>
              </form>
            </> : <>
              <p className="mt-1.5 text-xs text-muted-foreground">Get free ₦100 airtime reserved for new members with a verified Smart Browsers funding account.</p>
              <div className="my-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-left"><div className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /><p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">One-time requirement:</span> Generate your permanent PalmPay funding account using your own NIN or BVN. Once your 10-digit number is issued, this gift unlocks instantly.</p></div></div>
              <a href="/app/wallet#funding-account-section" onClick={closeModal} className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-sm font-semibold text-white hover:from-emerald-700 hover:to-teal-700">Generate Account & Claim ₦100 <ArrowRight className="ml-1.5 size-4" /></a>
            </>}
            <button type="button" onClick={closeModal} className="mt-3 py-1 text-xs text-muted-foreground hover:text-foreground">I will do this later</button>
          </>}
        </div>
      </div>
    </div>
  );
}
