import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { claimAndDeliverDataDrop, getDataDropDeliveryStatus, reserveDataDropSlot } from "@/lib/data-drop.functions";
import { Clock3, Gift, ShieldCheck, CheckCircle2, Loader2, AlertCircle, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Reservation = { reservation_id: string; reservation_token: string; expires_at: string; claim_mb: number; network: string; campaign_expires_at: string };
type ClaimResult = { success: boolean; claim_mb: number; network: string; status: string; message: string; reference?: string };

export const Route = createFileRoute("/drop/$code")({
  head: () => ({ meta: [
    { title: "Claim a Data Drop — Smart Browsers" },
    { name: "description", content: "Check availability and claim a shared Smart Browsers Data Drop." },
    { property: "og:title", content: "Claim a Data Drop — Smart Browsers" },
    { property: "og:description", content: "Check your shared data invitation and its delivery status with Smart Browsers." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: DataDropClaimPage,
});

function DataDropClaimPage() {
  const { code } = Route.useParams();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<ClaimResult | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [recipientPhone, setRecipientPhone] = useState("");

  const claimAction = useServerFn(claimAndDeliverDataDrop);
  const deliveryStatusAction = useServerFn(getDataDropDeliveryStatus);

  const drop = useQuery({
    queryKey: ["public-data-drop", code],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("data_drop_public_details", { _code: code });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row ? { ...row, max_claims: row.claimed_count + row.reserved_count + row.available_slots } : null;
    },
    refetchInterval: 5000,
    retry: false,
  });

  const deliveryStatus = useQuery({
    queryKey: ["data-drop-delivery-status", reservation?.reservation_id],
    queryFn: () => deliveryStatusAction({ data: { reservationId: reservation!.reservation_id } }),
    enabled: Boolean(claim?.status === "pending" && reservation),
    refetchInterval: claim?.status === "pending" ? 5000 : false,
    retry: 1,
  });

  useEffect(() => {
    const latest = deliveryStatus.data;
    if (!latest || !["delivered", "failed", "refunded"].includes(latest.status)) return;
    setClaim((current) => current?.status === "pending" ? {
      ...current,
      success: latest.success,
      status: latest.status,
      message: latest.message,
      reference: latest.reference ?? current.reference,
    } : current);
    if (latest.status !== "pending") sessionStorage.removeItem("sbr-data-drop-reservation");
  }, [deliveryStatus.data]);

  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!alive) return;
      setSignedIn(!!data.user);
      if (data.user) {
        supabase.from("profiles").select("phone").eq("id", data.user.id).maybeSingle().then(({ data: prof }) => {
          if (prof?.phone && alive) setRecipientPhone(prof.phone.replace(/^\+234/, "0"));
        });
      }
    });

    const saved = sessionStorage.getItem("sbr-data-drop-reservation");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as { code: string; reservation: Reservation };
        if (parsed.code.toUpperCase() === code.toUpperCase()) setReservation(parsed.reservation);
      } catch {
        sessionStorage.removeItem("sbr-data-drop-reservation");
      }
    }
    return () => { alive = false; };
  }, [code]);

  useEffect(() => {
    if (!reservation || claim) return;
    const tick = () => setSeconds(Math.max(0, Math.ceil((new Date(reservation.expires_at).getTime() - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [reservation, claim]);

  async function reserveSlot() {
    setBusy(true);
    setError("");
    try {
      const next = await reserveDataDropSlot({ data: { code: code.trim() } });
      setReservation(next as Reservation);
      sessionStorage.setItem("sbr-data-drop-reservation", JSON.stringify({ code, reservation: next }));
      const { data: user } = await supabase.auth.getUser();
      setSignedIn(!!user.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reserve a Data Drop slot.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!reservation) return;
    const digits = recipientPhone.replace(/\D/g, "");
    if (digits.length < 10) {
      setError("Please enter a valid 11-digit phone number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await claimAction({
        data: {
          reservationId: reservation.reservation_id,
          reservationToken: reservation.reservation_token,
          phone: recipientPhone,
        },
      });
      setClaim(result as ClaimResult);
      if (["delivered", "failed", "refunded"].includes(result.status)) {
        sessionStorage.removeItem("sbr-data-drop-reservation");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process your claim.");
    } finally {
      setBusy(false);
    }
  }

  const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-900 px-4 py-8">
      <section className="w-full max-w-md overflow-hidden rounded-[2rem] bg-card shadow-2xl">
        <div className="bg-gradient-to-br from-indigo-700 via-violet-700 to-cyan-600 px-6 py-7 text-center text-white">
          <div className="mx-auto grid size-16 place-items-center rounded-2xl border border-white/20 bg-white/15">
            <Gift className="size-8" />
          </div>
          <p className="mt-4 text-xs font-bold uppercase tracking-[.22em] text-cyan-100">Smart Browsers presents</p>
          <h1 className="mt-1 text-2xl font-black">You've received a Data Drop!</h1>
          <p className="mt-2 text-sm text-white/80">A little data gift, just for you.</p>
          {drop.data && (
            <div className="mt-3 inline-flex rounded-full border border-white/20 bg-white/15 px-4 py-1.5 text-xs font-bold">
              {drop.data.network} only · network is fixed for this giveaway
            </div>
          )}
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          {claim ? (
            <div className="py-3 text-center">
              <div className={`mx-auto grid size-16 place-items-center rounded-full ${claim.status === "delivered" ? "bg-emerald-100 text-emerald-700" : claim.status === "failed" || claim.status === "refunded" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>
                {claim.status === "delivered" ? <CheckCircle2 className="size-9"/> : claim.status === "failed" || claim.status === "refunded" ? <AlertCircle className="size-9"/> : <Loader2 className="size-9 animate-spin"/>}
              </div>
              <h2 className="mt-4 text-xl font-extrabold">{claim.status === "delivered" ? "Data delivered!" : claim.status === "failed" || claim.status === "refunded" ? "Delivery could not be completed" : "Delivery is being checked"}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{claim.message}</p>
              <p className="mt-3 rounded-xl bg-muted p-3 text-sm font-semibold">{claim.claim_mb}MB · {claim.network}</p>
              {claim.reference && <p className="mt-2 break-all text-xs text-muted-foreground">Reference: {claim.reference}</p>}
              {claim.status !== "delivered" && <p className="mt-3 text-xs text-muted-foreground">Please don't submit another claim while this reference is being resolved.</p>}
              <Link to="/app/$section" params={{ section: "social-data-wallet" }} className="mt-5 inline-flex w-full justify-center rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground">
                Go to Social Data Wallet
              </Link>
            </div>
          ) : (
            <>
              {drop.isLoading ? (
                <div className="rounded-xl bg-muted p-4 text-center text-sm">Loading available slots…</div>
              ) : drop.error || !drop.data ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">This giveaway is unavailable, expired or the link is invalid.</div>
              ) : (
                <div className="space-y-3">
                  <div className="text-center">
                    <p className="text-sm font-medium text-muted-foreground">{drop.data.title}</p>
                    <p className="mt-1 text-5xl font-black tracking-tight text-emerald-600">
                      {drop.data.per_claim_mb >= 1024 ? (drop.data.per_claim_mb / 1024).toFixed(2) + "GB" : drop.data.per_claim_mb + "MB"}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{drop.data.network} · fixed network</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-indigo-50 p-3"><p className="text-xl font-black text-indigo-700">{drop.data.max_claims}</p><p className="text-[11px] text-indigo-700">Total slots</p></div>
                    <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xl font-black text-emerald-700">{drop.data.claimed_count}</p><p className="text-[11px] text-emerald-700">Claimed</p></div>
                    <div className="rounded-xl bg-amber-50 p-3"><p className="text-xl font-black text-amber-700">{drop.data.available_slots}</p><p className="text-[11px] text-amber-700">Available</p></div>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 transition-all" style={{ width: Math.min(100, ((drop.data.claimed_count + drop.data.reserved_count) / drop.data.max_claims) * 100) + "%" }} />
                  </div>
                  <p className="text-center text-xs text-muted-foreground">{drop.data.reserved_count} slot(s) temporarily held · Updates automatically</p>
                </div>
              )}

              {reservation ? (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                    <ShieldCheck className="size-4"/> Slot temporarily reserved
                  </div>
                  <p className="mt-3 text-4xl font-black tabular-nums text-emerald-700 dark:text-emerald-300">{clock(seconds)}</p>
                  <p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-200/80">
                    {signedIn ? "Enter your phone number to receive your data reward." : "Complete registration or login before the reservation expires."}
                  </p>
                  {seconds === 0 && <p className="mt-2 text-sm font-semibold text-destructive">Your 10-minute hold has expired.</p>}
                </div>
              ) : (
                <div className="rounded-2xl border bg-muted/50 p-4 text-center">
                  <p className="text-sm text-muted-foreground">Secure your own slot before creating an account or logging in.</p>
                  <p className="mt-2 text-xs text-muted-foreground">Each person can claim once per Data Drop.</p>
                </div>
              )}

              {error && (
                <div className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <AlertCircle className="size-4 shrink-0" />
                  {error}
                </div>
              )}

              {!reservation || seconds === 0 ? (
                <button onClick={reserveSlot} disabled={busy || !drop.data || drop.data.available_slots <= 0} className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3.5 font-extrabold text-white shadow-lg disabled:opacity-60">
                  {busy ? <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin"/> Securing slot…</span> : !drop.data || drop.data.available_slots <= 0 ? "No slots available" : "Secure My Slot"}
                </button>
              ) : !signedIn ? (
                <div className="grid grid-cols-2 gap-3">
                  <Link to="/signup" className="rounded-xl bg-primary px-3 py-3 text-center text-sm font-bold text-primary-foreground">Create Account</Link>
                  <Link to="/login" className="rounded-xl border px-3 py-3 text-center text-sm font-bold">Login</Link>
                </div>
              ) : (
                <form onSubmit={handleClaim} className="space-y-3">
                  <div>
                    <label className="mb-1.5 block text-left text-xs font-bold text-muted-foreground">
                      Recipient {drop.data?.network || "MTN"} Phone Number:
                    </label>
                    <p className="mb-2 text-left text-xs text-muted-foreground">Enter the Nigerian phone number that should receive the data. Each account and recipient number can claim once per giveaway.</p>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <input
                        type="tel"
                        placeholder="e.g. 08012345678"
                        value={recipientPhone}
                        onChange={(e) => setRecipientPhone(e.target.value)}
                        className="w-full rounded-xl border bg-background py-3 pl-10 pr-4 text-base font-bold outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                        disabled={busy || seconds === 0}
                        required
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || seconds === 0}
                    className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3.5 font-extrabold text-white shadow-lg disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="size-5 animate-spin" /> Delivering Data...
                      </>
                    ) : (
                      <>
                        <Gift className="size-5" /> Claim Data Reward
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <Clock3 className="mt-0.5 size-4 shrink-0"/>
                This reservation lasts 10 minutes. The giveaway link expires 24 hours after activation. Each Data Drop uses one fixed network.
              </div>
            </>
          )}
        </div>
        <div className="border-t px-5 py-3 text-center text-xs text-muted-foreground">Smart Browsers · Browse More. Spend Less.</div>
      </section>
    </main>
  );
}
