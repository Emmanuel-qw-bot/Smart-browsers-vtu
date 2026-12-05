import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarClock, Gift, Layers3, LockKeyhole, Share2, Users, WalletCards, Sparkles, ShieldCheck } from "lucide-react";

const tools = [
  {
    title: "My Data Vault",
    description: "Buy a larger data allowance once, then redeem smaller portions whenever you need them.",
    detail: "Save data for later · Redeem in portions",
    icon: LockKeyhole,
    tone: "from-violet-600 to-indigo-600",
    tag: "Vault",
    href: "/app/datalock-vault",
    live: true,
  },
  {
    title: "Data Drop",
    description: "Create a shareable data giveaway link and let friends claim their own portions.",
    detail: "One link · Multiple recipients",
    icon: Share2,
    tone: "from-sky-500 to-cyan-500",
    tag: "Giveaways",
    href: "/app/data-drop",
    live: true,
  },
  {
    title: "Group Vault",
    description: "Pool contributions with friends, roommates or classmates and give everyone a personal share.",
    detail: "Contribute together · Redeem separately",
    icon: Users,
    tone: "from-fuchsia-600 to-pink-500",
    tag: "Shared data",
    live: false,
  },
  {
    title: "Schedule Data",
    description: "Choose a future time for an eligible data delivery instead of doing everything immediately.",
    detail: "Plan ahead · Stay in control",
    icon: CalendarClock,
    tone: "from-amber-500 to-orange-500",
    tag: "Planning",
    live: false,
  },
  {
    title: "Gift Data",
    description: "Send a data gift to someone using a simple, guided flow.",
    detail: "A thoughtful data top-up",
    icon: Gift,
    tone: "from-emerald-500 to-teal-500",
    tag: "Gifting",
    live: false,
  },
];

export function SocialDataWallet() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <section className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-800 p-5 text-white shadow-xl sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-cyan-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-fuchsia-500/20 blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="grid size-12 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/20">
              <WalletCards className="size-6 text-cyan-200" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[.2em] text-cyan-200">A smarter way to use data</p>
              <p className="text-2xl font-black tracking-tight sm:text-3xl">Social Data Wallet</p>
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-white/80 sm:text-base">
            Your data, your people, your timing. Save it, share it, plan it and send it — all from one simple place.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {[
              { label: "Save", icon: LockKeyhole },
              { label: "Split", icon: Layers3 },
              { label: "Schedule", icon: CalendarClock },
              { label: "Gift", icon: Gift },
            ].map(({ label, icon: Icon }) => (
              <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/90">
                <Icon className="size-3.5" />{label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">Explore your data tools</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choose what you want to do. Each tool has a simple purpose.</p>
        </div>
        <span className="hidden rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary sm:inline-flex">SBR 2026</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {tools.map((tool) => {
          const Icon = tool.icon;
          const content = (
            <article className={"group relative h-full overflow-hidden rounded-2xl border bg-card p-4 shadow-sm transition " + (tool.live ? "hover:-translate-y-0.5 hover:shadow-lg" : "opacity-90")}>
              <div className="flex items-start gap-3">
                <div className={"grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-sm " + tool.tone}>
                  <Icon className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold">{tool.title}</h3>
                    <span className={"rounded-full px-2 py-0.5 text-[10px] font-bold " + (tool.live ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>
                      {tool.live ? "Available section" : "Coming soon"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-5 text-muted-foreground">{tool.description}</p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">{tool.detail}</span>
                {tool.live ? <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">Open <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" /></span> : <span className="text-xs font-semibold text-muted-foreground">In development</span>}
              </div>
            </article>
          );
          return tool.live ? <Link key={tool.title} to="/app/$section" params={{ section: tool.href === "/app/data-drop" ? "data-drop" : "datalock-vault" }} className="block">{content}</Link> : <div key={tool.title}>{content}</div>;
        })}
      </div>

      <section className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-cyan-50 p-4 dark:border-emerald-900 dark:from-emerald-950/30 dark:to-cyan-950/20 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white"><ShieldCheck className="size-5" /></div>
          <div>
            <h3 className="font-bold">Your data stays under your control</h3>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">We'll show clear quantities, costs and delivery status before any live data action. Features marked Coming soon are not accepting orders yet.</p>
          </div>
        </div>
      </section>
      <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-xs text-muted-foreground"><Sparkles className="size-3.5" /> Smart Browsers · Browse More. Spend Less.</p>
    </div>
  );
}
