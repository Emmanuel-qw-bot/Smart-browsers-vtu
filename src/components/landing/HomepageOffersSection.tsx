import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Gift, Sparkles } from "lucide-react";
import { getPublicHomepageOffers } from "@/lib/homepage-offers.functions";

const naira = (kobo: number) =>
  "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });

export function HomepageOffersSection() {
  const getOffers = useServerFn(getPublicHomepageOffers);
  const { data } = useQuery({
    queryKey: ["public-homepage-offers"],
    queryFn: () => getOffers(),
    refetchInterval: 20_000,
    staleTime: 10_000,
    retry: false,
    refetchOnWindowFocus: true,
  });

  const welcome = data?.welcome;
  if (!welcome) return null;

  return (
    <section aria-label="Current Smart Browsers offers" className="mt-3 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-3">
      <article className="relative min-w-0 overflow-hidden rounded-xl border border-amber-300/70 bg-gradient-to-br from-emerald-950 via-emerald-800 to-green-700 p-2.5 text-white shadow-md sm:rounded-2xl sm:p-4 sm:shadow-lg">
        <div className="pointer-events-none absolute -right-8 -top-10 size-20 rounded-full bg-lime-300/20 blur-xl sm:size-32 sm:blur-2xl" />
        <div className="relative flex items-center justify-between gap-1">
          <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-white/15 px-1.5 py-1 text-[8px] font-extrabold uppercase tracking-wide sm:gap-1.5 sm:px-2.5 sm:text-[10px]">
            <Gift className="size-3 shrink-0 sm:size-3.5" /> New customer gift
          </span>
          <Sparkles className="size-4 shrink-0 text-lime-200 sm:size-5" />
        </div>
        <p className="relative mt-2 text-[8px] font-semibold uppercase tracking-wide text-emerald-100 sm:mt-3 sm:text-xs sm:tracking-widest">Free airtime</p>
        <p className="relative mt-0.5 text-xl font-black tracking-tight sm:text-3xl">{naira(welcome.amountKobo)}</p>
        <div className="relative mt-2 flex flex-col items-start justify-between gap-0.5 rounded-lg border border-white/15 bg-black/10 px-2 py-1.5 sm:mt-3 sm:flex-row sm:items-center sm:gap-2 sm:rounded-xl sm:px-3 sm:py-2">
          <span className="text-[8px] font-semibold text-white/90 sm:text-xs">Gift slots</span>
          <strong className="text-[10px] font-bold tabular-nums sm:text-sm">{welcome.remainingSlots}/{welcome.totalSlots} left</strong>
        </div>
        <p className="relative mt-1.5 text-[8px] leading-snug text-white/75 sm:mt-2 sm:text-[11px] sm:leading-relaxed">For eligible new customers while campaign slots last. Terms apply.</p>
        <Link to="/signup" className="relative mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-lime-300 px-2 py-2 text-[9px] font-extrabold text-emerald-950 transition hover:bg-lime-200 sm:mt-3 sm:gap-2 sm:rounded-xl sm:px-4 sm:py-2.5 sm:text-sm">
          Join now <ArrowRight className="size-3 sm:size-4" />
        </Link>
      </article>
    </section>
  );
}
