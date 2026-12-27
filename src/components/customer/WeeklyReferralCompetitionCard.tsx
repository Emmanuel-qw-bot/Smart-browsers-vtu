import { Trophy, ArrowRight } from "lucide-react";
import { Link } from "@tanstack/react-router";

export function WeeklyReferralCompetitionCard() {
  return (
    <Link to="/app/$section" params={{ section: "weekly-competition" }} className="block">
      <section className="relative overflow-hidden rounded-3xl border border-emerald-300/40 bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-4 text-white shadow-lg sm:p-5">
        <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-lime-200/15 blur-3xl" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold tracking-wide">
            <Trophy className="size-4 shrink-0 text-yellow-200" />
            <span>WEEKLY COMPETITION</span>
          </div>
          <span className="shrink-0 rounded-full border border-yellow-200/50 bg-yellow-300 px-2.5 py-1 text-[10px] font-black tracking-wider text-emerald-950">2 WINNERS</span>
        </div>
        <div className="relative mt-4">
          <h2 className="font-display text-xl font-extrabold leading-tight sm:text-2xl">Weekly Referral Competition</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-emerald-50">Bring friends to Smart Browsers, climb the leaderboard and win cash prizes.</p>
        </div>
        <div className="relative mt-4 flex items-center justify-between gap-3 rounded-2xl border border-white/20 bg-emerald-950/20 px-3.5 py-3">
          <div>
            <p className="text-sm font-extrabold text-yellow-100">Cash prizes for the top 2</p>
            <p className="mt-0.5 text-xs text-white/80">Only successful first data purchases count.</p>
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15"><ArrowRight className="size-5" /></span>
        </div>
        <p className="relative mt-3 text-center text-xs font-semibold text-emerald-100">View leaderboard and compete</p>
      </section>
    </Link>
  );
}
