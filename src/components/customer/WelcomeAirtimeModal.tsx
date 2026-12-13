import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Gift, Loader2, RefreshCw, ShieldCheck, Sparkles, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  claimWelcomeAirtime,
  getWelcomeAirtimeStatus,
} from "@/lib/welcome-airtime.functions";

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
  const [deliveryResult, setDeliveryResult] = useState<{
    status: DeliveryStatus;
    message: string;
  } | null>(null);

  const status = statusQuery.data;
  const eligible = !!status?.hasVerifiedFundingAccount;
  const activeClaim = status?.claim;

  // Keep the visible result synchronized with server-side delivery updates.
  // This allows a pending/uncertain request to become green or red after polling.
  useEffect(() => {
    if (!activeClaim) return;
    const messages: Record<DeliveryStatus, string> = {
      successful: "Your free ₦100 airtime has been delivered.",
      pending: "Your airtime request is still being processed. Your slot remains reserved.",
      uncertain: "We are still verifying the provider's delivery result. Your slot remains reserved; please do not submit again.",
      failed: "The provider confirmed that delivery failed. Your promotional slot has been released, so you can try again.",
    };
    setDeliveryResult((current) => {
      if (!current && activeClaim.status === "failed") return null;
      if (current || activeClaim.status === "successful" || activeClaim.status === "pending" || activeClaim.status === "uncertain" || activeClaim.status === "failed") {
        return { status: activeClaim.status, message: messages[activeClaim.status] };
      }
      return current;
    });
    if (activeClaim.status === "successful") {
      localStorage.setItem("sbr_welcome_bonus_claim_seen", "true");
    }
  }, [activeClaim?.status, activeClaim?.createdAt]);

  useEffect(() => {
    if (!status || status.remainingSlots <= 0) return;
    if (activeClaim?.status === "successful") return;

    const storageKey = eligible
      ? "sbr_welcome_bonus_claim_seen"
      : "sbr_welcome_bonus_intro_seen";
    if (localStorage.getItem(storageKey)) return;
    const timer = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(timer);
  }, [status, eligible, activeClaim?.status]);

  function closeModal() {
    const storageKey = eligible
      ? "sbr_welcome_bonus_claim_seen"
      : "sbr_welcome_bonus_intro_seen";
    localStorage.setItem(storageKey, "true");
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
      if (result.status === "successful") {
        localStorage.setItem("sbr_welcome_bonus_claim_seen", "true");
      }
    } catch (error) {
      setDeliveryResult({
        status: "failed",
        message: error instanceof Error ? error.message : "We could not process your welcome gift. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (!open || !status || status.remainingSlots <= 0) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-airtime-title"
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-emerald-500/30 bg-gradient-to-b from-card via-card to-background p-6 shadow-2xl sm:p-8"
      >
        <div className="pointer-events-none absolute -right-16 -top-16 size-36 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 size-36 rounded-full bg-amber-500/10 blur-3xl" />
        <button
          type="button"
          onClick={closeModal}
          aria-label="Close welcome airtime gift"
          className="absolute right-4 top-4 rounded-full p-2 text-muted-foreground hover:bg-muted"
        >
          <X className="size-5" />
        </button>

        <div className="relative text-center">
          {deliveryResult ? (
            <div className="space-y-4 py-2 text-center animate-in fade-in zoom-in-95 duration-200">
              {deliveryResult.status === "successful" && (
                <>
                  <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-emerald-500/20 text-emerald-500">
                    <CheckCircle2 className="size-10" />
                  </div>
                  <h3 id="welcome-airtime-title" className="text-xl font-black text-foreground">₦100 Airtime Delivered! 🎉</h3>
                  <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                    {deliveryResult.message}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Sent to {activeClaim?.network ?? network} ({activeClaim?.phone ?? phone}). Please check your phone balance or SMS alert.
                  </p>
                  <Button onClick={closeModal} className="w-full bg-emerald-600 font-bold text-white hover:bg-emerald-700">
                    Awesome, Thanks!
                  </Button>
                </>
              )}

              {(deliveryResult.status === "pending" || deliveryResult.status === "uncertain") && (
                <>
                  <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-amber-500/20 text-amber-500">
                    <Clock className="size-10" />
                  </div>
                  <h3 id="welcome-airtime-title" className="text-xl font-black text-foreground">Processing Delivery…</h3>
                  <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3 text-sm font-medium text-amber-700 dark:text-amber-300">
                    {deliveryResult.message}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Your request is awaiting provider confirmation. Your slot remains reserved. This screen checks for updates automatically.
                  </p>
                  <Button onClick={closeModal} className="w-full bg-amber-600 font-bold text-white hover:bg-amber-700">
                    I Understand
                  </Button>
                </>
              )}

              {deliveryResult.status === "failed" && (
                <>
                  <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-rose-500/20 text-rose-500">
                    <XCircle className="size-10" />
                  </div>
                  <h3 id="welcome-airtime-title" className="text-xl font-black text-foreground">Delivery Could Not Complete</h3>
                  <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-3 text-sm font-medium text-rose-700 dark:text-rose-300">
                    {deliveryResult.message}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Your promotional slot has been released. Check your phone number and try again.
                  </p>
                  <Button onClick={() => setDeliveryResult(null)} variant="outline" className="w-full">
                    <RefreshCw className="mr-2 size-4" /> Try Again
                  </Button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="relative mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-lg shadow-emerald-500/25">
                <Gift className="size-9" />
                <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-amber-400 text-black">
                  <Sparkles className="size-3" />
                </span>
              </div>

              <h3 id="welcome-airtime-title" className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {eligible ? "Claim Your Free ₦100 Airtime" : "A ₦100 Welcome Airtime Gift Awaits!"}
              </h3>

              {eligible ? (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Your verified funding account qualifies. Choose the network and phone number to receive your airtime.
                  </p>
                  <div className="my-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                    {status.remainingSlots} of {status.totalSlots} promotional slots remaining
                  </div>
                  <form onSubmit={submitClaim} className="space-y-3 text-left">
                    <label className="block text-sm font-semibold">
                      Network
                      <select
                        value={network}
                        onChange={(event) => setNetwork(event.target.value as Network)}
                        disabled={busy}
                        className="mt-1.5 w-full rounded-xl border bg-background px-3 py-3 text-base"
                      >
                        <option value="MTN">MTN</option>
                        <option value="Airtel">Airtel</option>
                        <option value="Glo">Glo</option>
                        <option value="9mobile">9mobile</option>
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Recipient phone number
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="08012345678"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        disabled={busy}
                        required
                        minLength={10}
                        maxLength={20}
                        className="mt-1.5 w-full rounded-xl border bg-background px-3 py-3 text-base"
                      />
                    </label>
                    <Button type="submit" disabled={busy || !phone.trim()} className="h-12 w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-base font-semibold text-white hover:from-emerald-700 hover:to-teal-700">
                      {busy ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing gift…</> : <>Send ₦100 Airtime <ArrowRight className="ml-2 size-4" /></>}
                    </Button>
                  </form>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    We reserved a ₦100 airtime gift for the first {status.totalSlots} members with a verified Smart Browsers funding account.
                  </p>
                  <div className="my-5 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-left">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        <span className="font-semibold text-foreground">One-time verification:</span> Generate your own PalmPay funding account using your own NIN or BVN. The gift can be claimed once the account is issued.
                      </p>
                    </div>
                  </div>
                  <a
                    href="/app/wallet#funding-account-section"
                    onClick={closeModal}
                    className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-base font-semibold text-white hover:from-emerald-700 hover:to-teal-700"
                  >
                    Generate Account & Claim ₦100 <ArrowRight className="ml-2 size-4" />
                  </a>
                </>
              )}

              <button
                type="button"
                onClick={closeModal}
                className="mt-3 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                I will do this later
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
