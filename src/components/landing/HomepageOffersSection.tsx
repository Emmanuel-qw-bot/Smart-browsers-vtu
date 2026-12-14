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
  });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const welcome = data?.welcome;
  const campaign = data?.dataCampaign;
  if (!welcome && !campaign) return null;

  return (
    <section aria-label="Current Smart Browsers offers" className="mt-5 grid gap-3 sm:grid-cols-2">
      {welcome && (
        <article className="relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-br from-emerald-950 via-emerald-800 to-green-700 p-4 text-white shadow-lg">
          <div className="pointer-events-none absolute -right-8 -top-10 size-32 rounded-full bg-lime-300/20 blur-2xl" />
          <div className="relative flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider">
              <Gift className="size-3.5" /> New customer gift
            </span>
            <Sparkles className="size-5 text-lime-200" />
          </div>
          <p className="relative mt-3 text-xs font-semibold uppercase tracking-widest text-emerald-100">Free welcome airtime</p>
          <p className="relative mt-0.5 text-3xl font-black tracking-tight">{naira(welcome.amountKobo)}</p>
          <div className="relative mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/10 px-3 py-2">
            <span className="text-xs font-semibold text-white/90">Welcome gift slots</span>
            <strong className="text-sm tabular-nums">{welcome.remainingSlots} / {welcome.totalSlots} left</strong>
          </div>
          <p className="relative mt-2 text-[11px] leading-relaxed text-white/75">For eligible new customers while campaign slots last. Terms apply.</p>
          <Link to="/signup" className="relative mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 px-4 py-2.5 text-sm font-extrabold text-emerald-950 transition hover:bg-lime-200">
            Create account <ArrowRight className="size-4" />
          </Link>
        </article>
      )}

      {campaign && (
        <article className="relative overflow-hidden rounded-2xl border border-emerald-300/70 bg-gradient-to-br from-green-700 via-emerald-700 to-teal-800 p-4 text-white shadow-lg">
          <div className="pointer-events-none absolute -right-8 -top-10 size-32 rounded-full bg-lime-200/20 blur-2xl" />
          <div className="relative flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider">
              <Flame className="size-3.5" /> Data campaign
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-white/85">
              <Clock3 className="size-3.5" /> {timeLeft(campaign.endsAt, now)}
            </span>
          </div>
          <p className="relative mt-3 text-xs font-semibold uppercase tracking-widest text-emerald-100">{campaign.networkName} · Limited slots</p>
          <p className="relative mt-0.5 text-xl font-black leading-tight">{campaign.planName}</p>
          <p className="relative mt-0.5 text-xs text-white/80">
            {campaign.planSizeMb >= 1024 ? `${(campaign.planSizeMb / 1024).toFixed(campaign.planSizeMb % 1024 ? 1 : 0)}GB` : `${campaign.planSizeMb}MB`} data bundle
          </p>
          <div className="relative mt-2 flex flex-wrap items-baseline gap-2">
            <strong className="text-2xl font-black">{naira(campaign.promoPriceKobo)}</strong>
            <span className="text-sm font-semibold text-white/75 line-through decoration-white/90 decoration-2">{naira(campaign.normalPriceKobo)}</span>
            {campaign.normalPriceKobo > campaign.promoPriceKobo && (
              <span className="rounded-full bg-lime-300 px-2 py-0.5 text-[10px] font-black text-emerald-950">
                {Math.round((1 - campaign.promoPriceKobo / campaign.normalPriceKobo) * 100)}% OFF
              </span>
            )}
          </div>
          <div className="relative mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/10 px-3 py-2">
            <span className="text-xs font-semibold text-white/90">Campaign slots</span>
            <strong className="text-sm tabular-nums">{campaign.remainingSlots} / {campaign.totalSlots} left</strong>
          </div>
          <Link to="/signup" className="relative mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-50">
            Sign up to access offer <ArrowRight className="size-4" />
          </Link>
        </article>
      )}
    </section>
  );
}
