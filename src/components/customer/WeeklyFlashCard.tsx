import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { getWeeklyFlashDashboard } from "@/lib/weekly-flash.functions";

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const formatSize = (mb: number) => mb >= 1024 ? `${Number((mb / 1024).toFixed(2))}GB` : `${mb}MB`;

export function WeeklyFlashCard() {
  const query = useQuery({ queryKey: ["weekly-flash-dashboard"], queryFn: () => getWeeklyFlashDashboard(), refetchInterval: 30000 });
  const data = query.data;
  if (!data?.ready || !data.cycle || !data.settings.enabled || data.stage === "paused" || data.stage === "ended") return null;
  const slotsLeft = Math.max(0, data.cycle.total_slots - data.cycle.claimed_slots);
  const topPlans = data.plans.slice(0, 3);
  return <Link to="/app/$section" params={{ section: "weekly-flash" }} className="block">
    <section className="rounded-3xl border border-primary/30 bg-card p-4 shadow-soft transition hover:border-primary/60 sm:p-5">
      <div className="flex items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary"><Sparkles className="size-3.5" />WEEKLY FLASH DROP</span><span className="rounded-full border bg-muted px-2.5 py-1 text-[10px] font-bold">{data.stage === "flash" ? "DROP LIVE" : data.stage === "joining" ? "PASS OPEN" : "OPENING SOON"}</span></div>
      <h2 className="mt-3 font-display text-xl font-extrabold">{topPlans.length ? topPlans.map((p: any) => `${formatSize(p.plan_size_mb)} ${naira(p.promo_price_kobo)}`).join(" · ") : "Weekly promo data & guaranteed rate"}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{naira(data.cycle.pass_fee_kobo)} weekly pass · Guaranteed {data.cycle.guaranteed_buys_per_pass}× 1GB at {naira(data.cycle.guaranteed_price_kobo)} · {slotsLeft} flash slots left</p>
      <div className="mt-3 flex items-center justify-between text-xs font-bold text-primary"><span>Open Weekly Flash Drop</span><ArrowRight className="size-4" /></div>
    </section>
  </Link>;
}
