import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Clock3, Gift, ShieldCheck, CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Reservation = { reservation_id: string; reservation_token: string; expires_at: string; claim_mb: number; network: string; campaign_expires_at: string };
type ClaimResult = { success: boolean; claim_mb: number; network: string; status: string; message: string };

export const Route = createFileRoute("/drop/$code")({ component: DataDropClaimPage });

function DataDropClaimPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [claim, setClaim] = useState<ClaimResult | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => { if (alive) setSignedIn(!!data.user); });
    const saved = sessionStorage.getItem("sbr-data-drop-reservation");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as { code: string; reservation: Reservation };
        if (parsed.code.toUpperCase() === code.toUpperCase()) setReservation(parsed.reservation);
      } catch { sessionStorage.removeItem("sbr-data-drop-reservation"); }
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

  useEffect(() => {
    if (!signedIn || !reservation || claim || seconds <= 0) return;
    let cancelled = false;
    setBusy(true);
    supabase.rpc("data_drop_confirm_reservation", {
      _reservation_id: reservation.reservation_id,
      _token: reservation.reservation_token,
    } as any).then(({ data, error: rpcError }) => {
      if (cancelled) return;
      if (rpcError) setError(rpcError.message);
      else {
        setClaim(data as ClaimResult);
        sessionStorage.removeItem("sbr-data-drop-reservation");
      }
      setBusy(false);
    });
    return () => { cancelled = true; };
  }, [signedIn, reservation, claim, seconds]);

  async function reserveSlot() {
    setBusy(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("data_drop_reserve", { _code: code.toUpperCase() } as any);
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    const next = data as Reservation;
    setReservation(next);
    sessionStorage.setItem("sbr-data-drop-reservation", JSON.stringify({ code, reservation: next }));
    const { data: user } = await supabase.auth.getUser();
    setSignedIn(!!user.user);
  }

  const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2,"0")}:${String(n % 60).padStart(2,"0")}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-900 px-4 py-8">
      <section className="w-full max-w-md overflow-hidden rounded-[2rem] bg-card shadow-2xl">
        <div className="bg-gradient-to-br from-indigo-700 via-violet-700 to-cyan-600 px-6 py-7 text-center text-white">
          <div className="mx-auto grid size-16 place-items-center rounded-2xl border border-white/20 bg-white/15"><Gift className="size-8" /></div>
          <p className="mt-4 text-xs font-bold uppercase tracking-[.22em] text-cyan-100">Smart Browsers presents</p>
          <h1 className="mt-1 text-2xl font-black">You've received a Data Drop!</h1>
          <p className="mt-2 text-sm text-white/80">A little data gift, just for you.</p>
        </div>
        <div className="space-y-5 p-5 sm:p-6">
          {claim ? (
            <div className="py-3 text-center">
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-100 text-emerald-700"><CheckCircle2 className="size-9"/></div>
              <h2 className="mt-4 text-xl font-extrabold">Your slot is secured!</h2>
              <p className="mt-2 text-sm text-muted-foreground">{claim.message}</p>
              <p className="mt-3 rounded-xl bg-muted p-3 text-sm font-semibold">{claim.claim_mb}MB · {claim.network}</p>
              <p className="mt-3 text-xs text-muted-foreground">Data delivery confirmation will appear once the provider fulfilment connection is enabled.</p>
              <Link to="/app/$section" params={{section:"social-data-wallet"}} className="mt-5 inline-flex w-full justify-center rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground">Go to Social Data Wallet</Link>
            </div>
          ) : (
            <>
              <div className="text-center">
                <p className="text-sm font-medium text-muted-foreground">Your giveaway</p>
                <p className="mt-1 text-5xl font-black tracking-tight text-emerald-600">{reservation ? reservation.claim_mb : "—"}<span className="ml-1 text-2xl">MB</span></p>
                <p className="mt-1 text-sm text-muted-foreground">{reservation?.network ?? "Data bundle"}</p>
              </div>
              {reservation ? (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"><ShieldCheck className="size-4"/> Slot temporarily reserved</div>
                  <p className="mt-3 text-4xl font-black tabular-nums text-emerald-700 dark:text-emerald-300">{clock(seconds)}</p>
                  <p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-200/80">Complete registration or login before the reservation expires.</p>
                  {seconds === 0 && <p className="mt-2 text-sm font-semibold text-destructive">Your 10-minute hold has expired.</p>}
                </div>
              ) : (
                <div className="rounded-2xl border bg-muted/50 p-4 text-center">
                  <p className="text-sm text-muted-foreground">Secure your own slot before creating an account or logging in.</p>
                  <p className="mt-2 text-xs text-muted-foreground">Each person can claim once per Data Drop.</p>
                </div>
              )}
              {error && <div className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><AlertCircle className="size-4 shrink-0"/>{error}</div>}
              {!reservation || seconds === 0 ? (
                <button onClick={reserveSlot} disabled={busy} className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3.5 font-extrabold text-white shadow-lg disabled:opacity-60">
                  {busy ? <span className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin"/> Securing slot…</span> : "Secure My Slot"}
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Link to="/signup" className="rounded-xl bg-primary px-3 py-3 text-center text-sm font-bold text-primary-foreground">Create Account</Link>
                  <Link to="/login" className="rounded-xl border px-3 py-3 text-center text-sm font-bold">Login</Link>
                </div>
              )}
              <div className="flex items-start gap-2 text-xs text-muted-foreground"><Clock3 className="mt-0.5 size-4 shrink-0"/>This reservation lasts 10 minutes. The giveaway link itself expires 24 hours after its creator publishes it.</div>
            </>
          )}
        </div>
        <div className="border-t px-5 py-3 text-center text-xs text-muted-foreground">Smart Browsers · Browse More. Spend Less.</div>
      </section>
    </main>
  );
}
