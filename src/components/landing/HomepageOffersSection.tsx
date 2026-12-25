import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Clock3, Flame, Gift, Sparkles } from "lucide-react";
import { getPublicHomepageOffers } from "@/lib/homepage-offers.functions";

const naira = (kobo: number) =>
  "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });

function timeLeft(value: string, now: number) {
  const ms = new Date(value).getTime() - now;
  if (ms <= 0) return "Campaign ended";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return days > 0 ? `${days}d ${hours}h left` : `${hours}h ${minutes}m left`;
}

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
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const welcome = data?.welcome;
  const campaign = data?.dataCampaign;
  const campaignStatus = data?.dataCampaignStatus ?? "none";
  if (!welcome && !campaign && campaignStatus === "none") return null;

  return (
    <section aria-label="Current Smart Browsers offers" className="mt-3 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-3">
      {welcome && (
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
      )}

      {!campaign && (
        <article className="relative min-w-0 overflow-hidden rounded-xl border border-emerald-300/70 bg-gradient-to-br from-green-800 via-emerald-800 to-teal-900 p-2.5 text-white shadow-md sm:rounded-2xl sm:p-4 sm:shadow-lg">
          <div className="relative flex items-center gap-1 rounded-full bg-white/15 px-1.5 py-1 text-[8px] font-extrabold uppercase tracking-wide sm:gap-1.5 sm:px-2.5 sm:text-[10px]">
            <Flame className="size-3 shrink-0 sm:size-3.5" /> Data flash sale
          </div>
          <p className="relative mt-2 text-sm font-black leading-tight sm:mt-3 sm:text-xl">
            {campaignStatus === "error" ? "Offer temporarily unavailable" : "New data deals coming soon"}
          </p>
          <p className="relative mt-1 text-[8px] leading-snug text-white/80 sm:text-xs sm:leading-relaxed">
            {campaignStatus === "error"
              ? "We're refreshing the campaign details. Please check again shortly."
              : "Our limited-slot data offers will appear here as soon as a campaign is activated."}
          </p>
          <Link to="/signup" className="relative mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-white px-2 py-2 text-[9px] font-extrabold text-emerald-800 transition hover:bg-emerald-50 sm:mt-3 sm:gap-2 sm:rounded-xl sm:px-4 sm:py-2.5 sm:text-sm">
            Explore Smart Browsers <ArrowRight className="size-3 sm:size-4" />
          </Link>
        </article>
      )}

      {campaign && (
        <article className="relative min-w-0 overflow-hidden rounded-xl border border-emerald-300/70 bg-gradient-to-br from-green-700 via-emerald-700 to-teal-800 p-2.5 text-white shadow-md sm:rounded-2xl sm:p-4 sm:shadow-lg">
          <div className="pointer-events-none absolute -right-8 -top-10 size-20 rounded-full bg-lime-200/20 blur-xl sm:size-32 sm:blur-2xl" />
          <div className="relative flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider">
              <Flame className="size-3 shrink-0 sm:size-3.5" /> Data campaign
            </span>
            <span className="inline-flex items-center gap-1 text-[8px] font-semibold text-white/85 sm:text-[10px]">
              <Clock3 className="size-3 shrink-0 sm:size-3.5" /> {timeLeft(campaign.endsAt, now)}
            </span>
          </div>
          <p className="relative mt-2 text-[8px] font-semibold uppercase tracking-wide text-emerald-100 sm:mt-3 sm:text-xs sm:tracking-widest">{campaign.networkName} · Data campaign</p>
          <p className="relative mt-0.5 text-sm font-black leading-tight sm:text-xl">{campaign.planName}</p>
          <p className="relative mt-0.5 text-[8px] text-white/80 sm:text-xs">
            {campaign.planSizeMb >= 1024 ? `${(campaign.planSizeMb / 1024).toFixed(campaign.planSizeMb % 1024 ? 1 : 0)}GB` : `${campaign.planSizeMb}MB`} data bundle
          </p>
          <div className="relative mt-1 flex flex-wrap items-baseline gap-1 sm:mt-2 sm:gap-2">
            <strong className="text-lg font-black sm:text-2xl">{naira(campaign.promoPriceKobo)}</strong>
            <span className="text-[9px] font-semibold text-white/75 line-through decoration-white/90 decoration-2 sm:text-sm">{naira(campaign.normalPriceKobo)}</span>
            {campaign.normalPriceKobo > campaign.promoPriceKobo && (
              <span className="rounded-full bg-lime-300 px-1.5 py-0.5 text-[8px] font-black text-emerald-950 sm:px-2 sm:text-[10px]">
                {Math.round((1 - campaign.promoPriceKobo / campaign.normalPriceKobo) * 100)}% OFF
              </span>
            )}
          </div>
          <div className="relative mt-2 flex flex-col items-start justify-between gap-0.5 rounded-lg border border-white/15 bg-black/10 px-2 py-1.5 sm:flex-row sm:items-center sm:gap-2 sm:rounded-xl sm:px-3 sm:py-2">
            <span className="text-xs font-semibold text-white/90">Slots</span>
            <strong className="text-sm tabular-nums">{campaign.remainingSlots}/{campaign.totalSlots} left</strong>
          </div>
          <Link to="/signup" className="relative mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg bg-white px-2 py-2 text-[9px] font-extrabold text-emerald-800 transition hover:bg-emerald-50 sm:mt-3 sm:gap-2 sm:rounded-xl sm:px-4 sm:py-2.5 sm:text-sm">
            {campaign.soldOut ? "Sold out" : "View offer"} <ArrowRight className="size-3 sm:size-4" />
          </Link>
        </article>
      )}
    </section>
  );
}
