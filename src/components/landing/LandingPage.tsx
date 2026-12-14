import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowRight, CheckCircle2, Gift, ShieldCheck, Wifi, Smartphone, Store, Users, Zap, Wallet, MessageCircle, Mail, MapPin, Phone, Sparkles } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { HomepageSlideshow } from "./HomepageSlideshow";
import { HomepageOffersSection } from "./HomepageOffersSection";

type PublicBusiness = {
  business_name: string;
  business_address: string;
  business_address_public: boolean;
  phone: string;
  phone_enabled: boolean;
  support_email: string;
  email_enabled: boolean;
  whatsapp_number: string;
  whatsapp_enabled: boolean;
  support_hours: string;
};

const serviceCards = [
  { icon: Wifi, color: "blue", title: "Data Bundles", text: "Explore affordable bundles across major Nigerian networks.", href: "/signup", action: "Buy Data" },
  { icon: Smartphone, color: "emerald", title: "Airtime", text: "Top up your line whenever you need to.", href: "/signup", action: "Buy Airtime" },
  { icon: Users, color: "violet", title: "Squad Recharge", text: "Recharge multiple people conveniently in one go.", href: "/signup", action: "Get Started" },
  { icon: Gift, color: "amber", title: "Rewards & Referrals", text: "Your loyalty matters. Invite friends and unlock rewards.", href: "/signup", action: "Join & Earn" },
  { icon: Store, color: "rose", title: "Mini Shop", text: "Create a simple storefront and manage your products.", href: "/signup", action: "Explore Mini Shop" },
  { icon: Wallet, color: "teal", title: "Airtime to Cash", text: "Submit eligible airtime conversion requests.", href: "/signup", action: "Get Started" },
  { icon: Zap, color: "orange", title: "Weekend Rush", text: "Watch out for special weekend deals and giveaways.", href: "/signup", action: "Join Smart Browsers" },
  { icon: ShieldCheck, color: "slate", title: "DataLock Vault", text: "Explore controlled data delivery features.", href: "/signup", action: "Explore" },
 ] as const;

const serviceColors: Record<(typeof serviceCards)[number]["color"], { card: string; icon: string; link: string; accent: string }> = {
  blue: { card: "border-blue-200/70 bg-blue-50/60 hover:border-blue-300 dark:border-blue-900/60 dark:bg-blue-950/20", icon: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300", link: "text-blue-700 dark:text-blue-300", accent: "bg-blue-500" },
  emerald: { card: "border-emerald-200/70 bg-emerald-50/60 hover:border-emerald-300 dark:border-emerald-900/60 dark:bg-emerald-950/20", icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300", link: "text-emerald-700 dark:text-emerald-300", accent: "bg-emerald-500" },
  violet: { card: "border-violet-200/70 bg-violet-50/60 hover:border-violet-300 dark:border-violet-900/60 dark:bg-violet-950/20", icon: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300", link: "text-violet-700 dark:text-violet-300", accent: "bg-violet-500" },
  amber: { card: "border-amber-200/70 bg-amber-50/60 hover:border-amber-300 dark:border-amber-900/60 dark:bg-amber-950/20", icon: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300", link: "text-amber-700 dark:text-amber-300", accent: "bg-amber-500" },
  rose: { card: "border-rose-200/70 bg-rose-50/60 hover:border-rose-300 dark:border-rose-900/60 dark:bg-rose-950/20", icon: "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300", link: "text-rose-700 dark:text-rose-300", accent: "bg-rose-500" },
  teal: { card: "border-teal-200/70 bg-teal-50/60 hover:border-teal-300 dark:border-teal-900/60 dark:bg-teal-950/20", icon: "bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300", link: "text-teal-700 dark:text-teal-300", accent: "bg-teal-500" },
  orange: { card: "border-orange-200/70 bg-orange-50/60 hover:border-orange-300 dark:border-orange-900/60 dark:bg-orange-950/20", icon: "bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300", link: "text-orange-700 dark:text-orange-300", accent: "bg-orange-500" },
  slate: { card: "border-slate-200/70 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800/60 dark:bg-slate-900/20", icon: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300", link: "text-slate-700 dark:text-slate-300", accent: "bg-slate-500" },
};

const steps = [
  { number: "01", title: "Create your account", text: "Sign up securely and verify your email." },
  { number: "02", title: "Fund your wallet", text: "Choose an available funding method." },
  { number: "03", title: "Choose a service", text: "Use the service you need from your dashboard." },
];

function useScrollReveal() {
  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      nodes.forEach((node) => node.classList.add("reveal-visible"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("reveal-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);
}

export function LandingPage() {
  useScrollReveal();
  const [business, setBusiness] = useState<PublicBusiness | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    let active = true;
    supabasePublicSettings().then((value) => { if (active) setBusiness(value); });
    return () => { active = false; };
  }, []);

  const displayName = business?.business_name?.trim() || "Smart Browsers";
  const phone = business?.phone?.trim() || "";
  const whatsapp = business?.whatsapp_number?.replace(/\D/g, "") || "";
  const email = business?.support_email?.trim() || "";
  const address = business?.business_address?.trim() || "";
  const faqs = [
    ["How do I get started?", "Create an account, verify your email, fund your wallet using an available option, and choose a service."],
    ["Do I need an account to buy data?", "Yes. Press Buy Data to create an account or log in before purchasing."],
    ["Where can I get help?", "Use the contact details published below or the support options available after you sign in."],
    ["How do rewards work?", "Eligible activities may earn rewards. Current reward rules and availability are shown inside your account."],
  ];

  return (
    <main className="min-h-screen overflow-hidden bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="/" aria-label="Smart Browsers homepage" className="shrink-0"><LogoMark /></a>
          <nav className="hidden items-center gap-5 text-sm font-medium md:flex">
            <a href="#how-it-works" className="hover:text-primary">How it works</a>
            <a href="#services" className="hover:text-primary">Services</a>
            <a href="#why-us" className="hover:text-primary">Why us</a>
            <a href="#faq" className="hover:text-primary">FAQs</a>
            <a href="#contact" className="hover:text-primary">Contact</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="rounded-xl border px-3 py-2 text-sm font-semibold">Login</Link>
            <Link to="/signup" className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-soft">Sign up</Link>
          </div>
        </div>
      </header>

      <section className="relative isolate">
        <div className="pointer-events-none absolute -left-28 top-10 size-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -right-28 bottom-0 size-80 rounded-full bg-emerald-300/20 blur-3xl" />
        <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 py-3 sm:gap-10 sm:px-8 sm:py-16 lg:grid-cols-2">
          <div data-reveal className="scroll-reveal">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-sm font-bold text-primary"><Sparkles className="size-4" /> Browse more. Spend less.</p>
            <h1 className="font-display text-4xl font-extrabold leading-[1.08] sm:text-6xl">Your everyday digital services, <span className="text-primary">made simpler.</span></h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground sm:mt-5 sm:text-lg">Data, airtime, rewards and handy tools for everyday life — all in one place with Smart Browsers.</p>
            <HomepageOffersSection />
            <div className="mt-3 hidden flex-wrap gap-3 sm:mt-5 sm:flex">
              <Link to="/signup" className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3.5 font-bold text-primary-foreground shadow-brand transition hover:-translate-y-0.5">Create Account <ArrowRight className="size-4" /></Link>
              <Link to="/login" className="rounded-2xl border bg-card px-5 py-3.5 font-bold transition hover:-translate-y-0.5">Login</Link>
            </div>
            <div className="mt-4 hidden items-center gap-2 text-sm text-muted-foreground sm:mt-7 sm:flex"><CheckCircle2 className="size-4 text-primary" /> Services and account tools in one dashboard</div>
            <HomepageSlideshow />
          </div>
          <div data-reveal className="scroll-reveal reveal-delay-2 relative mx-auto w-full max-w-lg">
            <div className="float-soft rounded-[2rem] border bg-card p-5 shadow-2xl sm:p-7">
              <div className="flex items-center justify-between"><LogoMark/><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">Welcome</span></div>
              <div className="mt-6 rounded-2xl bg-brand p-5 text-primary-foreground">
                <p className="text-sm opacity-80"><span className="brand-write">Smart Browsers</span></p><p className="mt-1 text-2xl font-extrabold">Everything you need.</p><p className="mt-2 text-sm opacity-80">Simple. Convenient. Rewarding.</p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {[[Wifi,"Data"],[Smartphone,"Airtime"],[Gift,"Rewards"],[Store,"Mini Shop"]].map(([Icon,label]:any,i)=><div key={label} className={`rounded-2xl border p-3 transition hover:-translate-y-1 ${i===0?"bg-primary/5":""}`}><Icon className="size-5 text-primary"/><p className="mt-2 font-semibold">{label}</p><p className="text-xs text-muted-foreground">Explore service</p></div>)}
              </div>
            </div>
            <span className="absolute -bottom-5 -left-4 rounded-2xl border bg-card px-4 py-3 shadow-lg"><span className="text-sm font-bold text-primary">Loyalty is rewarded ✨</span></span>
          </div>
        </div>
        <a href="#how-it-works" className="mx-auto mb-8 flex w-fit items-center gap-2 text-sm text-muted-foreground"><ArrowDown className="size-4 animate-bounce"/> Scroll to explore</a>
      </section>

      <section id="how-it-works" className="bg-muted/60 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div data-reveal className="scroll-reveal text-center"><p className="font-bold uppercase tracking-widest text-primary">Getting started</p><h2 className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">Three steps. That's it.</h2><p className="mt-3 text-muted-foreground">Open an account and start exploring.</p></div>
          <div className="mt-9 grid gap-4 md:grid-cols-3">
            {steps.map((step,i)=><article data-reveal key={step.number} className={`scroll-reveal rounded-3xl border bg-card p-6 text-center shadow-soft transition hover:-translate-y-1 reveal-delay-${i+1}`}><span className={`mx-auto grid size-12 place-items-center rounded-2xl font-black ${["bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300","bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300","bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"][i]}`}>{step.number}</span><h3 className="mt-4 text-lg font-bold">{step.title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p></article>)}
          </div>
        </div>
      </section>

      <section id="services" className="py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div data-reveal className="scroll-reveal text-center"><p className="font-bold uppercase tracking-widest text-primary">What you can do</p><h2 className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">Services in one place</h2><p className="mx-auto mt-3 max-w-2xl text-muted-foreground">Pick what you need. Sign in or create an account to access the services.</p></div>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {serviceCards.map(({icon:Icon,title,text,href,action,color},i)=>{const palette=serviceColors[color];return <article data-reveal key={title} className={`scroll-reveal relative overflow-hidden rounded-3xl border p-5 shadow-soft transition duration-300 hover:-translate-y-1 ${palette.card} reveal-delay-${i%4+1}`}><span className={`absolute inset-x-0 top-0 h-1 ${palette.accent}`}/><span className={`grid size-12 place-items-center rounded-2xl ${palette.icon}`}><Icon className="size-6"/></span><h3 className="mt-4 font-bold">{title}</h3><p className="mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">{text}</p><Link to={href} className={`mt-4 inline-flex items-center gap-2 text-sm font-bold ${palette.link}`}>{action}<ArrowRight className="size-4"/></Link></article>})}
          </div>
        </div>
      </section>

      <section id="why-us" className="bg-brand py-16 text-primary-foreground sm:py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div data-reveal className="scroll-reveal text-center"><p className="font-bold uppercase tracking-widest text-primary-foreground/70">Why Smart Browsers?</p><h2 className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">More than just top-ups.</h2><p className="mx-auto mt-3 max-w-xl text-primary-foreground/75">Convenience, useful features and reasons to keep coming back.</p></div>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {["Convenient access to everyday services","Rewards and referral opportunities","Simple account and transaction history","Useful tools for small vendors"].map((text,i)=><div data-reveal key={text} className={`scroll-reveal rounded-2xl border border-white/15 bg-white/5 p-5 reveal-delay-${i+1}`}><CheckCircle2 className={`size-6 ${["text-sky-300","text-amber-300","text-violet-300","text-emerald-300"][i]}`}/><p className="mt-3 font-semibold">{text}</p></div>)}
          </div>
        </div>
      </section>

      <section id="faq" className="py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 sm:px-8 lg:grid-cols-2">
          <div data-reveal className="scroll-reveal rounded-3xl border bg-card p-6 shadow-soft"><p className="inline-flex rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">FAQ</p><h2 className="mt-3 font-display text-3xl font-extrabold">Questions? We've got answers.</h2><p className="mt-3 text-muted-foreground">Get the basics before you join.</p><a href="#contact" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground">Contact Support <ArrowRight className="size-4"/></a></div>
          <div className="space-y-3">
            {faqs.map(([question,answer],i)=><article data-reveal key={question} className={`scroll-reveal rounded-2xl border bg-card p-4 reveal-delay-${i+1}`}><button className="flex w-full items-center justify-between gap-4 text-left font-semibold" onClick={()=>setOpenFaq(openFaq===i?null:i)}>{question}<span className="text-primary">{openFaq===i?"−":"+"}</span></button>{openFaq===i&&<p className="mt-3 text-sm leading-relaxed text-muted-foreground">{answer}</p>}</article>)}
          </div>
        </div>
      </section>

      <section id="contact" className="bg-muted/60 py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div data-reveal className="scroll-reveal mb-8 text-center"><p className="font-bold uppercase tracking-widest text-primary">Official information</p><h2 className="mt-2 font-display text-3xl font-extrabold">Contact & Business Details</h2><p className="mt-2 text-muted-foreground">Need assistance? Reach us through the published channels.</p></div>
          <div data-reveal className="scroll-reveal mx-auto grid max-w-3xl gap-3 rounded-3xl border bg-card p-5 shadow-soft sm:grid-cols-2 sm:p-7">
            <div className="sm:col-span-2"><LogoMark/><p className="mt-3 font-semibold">{displayName}</p></div>
            {business?.business_address_public&&address&&<div className="flex gap-3 rounded-2xl bg-muted p-4 sm:col-span-2"><MapPin className="size-5 shrink-0 text-primary"/><div><p className="text-sm font-semibold">Business address</p><p className="text-sm text-muted-foreground">{address}</p></div></div>}
            {business?.phone_enabled&&phone&&<a href={`tel:${phone}`} className="flex items-center gap-3 rounded-2xl bg-muted p-4"><Phone className="size-5 text-primary"/><div><p className="text-sm font-semibold">Phone</p><p className="text-sm text-muted-foreground">{phone}</p></div></a>}
            {business?.email_enabled&&email&&<a href={`mailto:${email}`} className="flex items-center gap-3 rounded-2xl bg-muted p-4"><Mail className="size-5 text-primary"/><div><p className="text-sm font-semibold">Email</p><p className="break-all text-sm text-muted-foreground">{email}</p></div></a>}
            {business?.whatsapp_enabled&&whatsapp&&<a target="_blank" rel="noreferrer" href={`https://wa.me/${whatsapp}`} className="flex items-center gap-3 rounded-2xl bg-muted p-4"><MessageCircle className="size-5 text-primary"/><div><p className="text-sm font-semibold">WhatsApp</p><p className="text-sm text-muted-foreground">Chat with support</p></div></a>}
            {business?.support_hours&&<p className="text-sm text-muted-foreground sm:col-span-2">Support hours: {business.support_hours}</p>}
            {!business&&( <p className="text-sm text-muted-foreground sm:col-span-2">Business contact information is being loaded.</p> )}
          </div>
        </div>
      </section>

      <footer className="bg-charcoal py-8 text-charcoal-foreground">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div><LogoMark className="text-charcoal-foreground"/><p className="mt-3 max-w-sm text-sm text-charcoal-foreground/70">Browse more. Spend less. Your everyday digital services in one place.</p></div>
          <div className="flex flex-wrap gap-4 text-sm"><a href="#services" className="hover:underline">Services</a><a href="#faq" className="hover:underline">FAQs</a><a href="#contact" className="hover:underline">Contact</a><Link to="/signup" className="hover:underline">Create account</Link><Link to="/login" className="hover:underline">Login</Link></div>
        <div className="text-sm text-charcoal-foreground/70">{address&&business?.business_address_public&&<p className="mb-2 flex gap-2"><MapPin className="size-4 shrink-0"/>{address}</p>}{phone&&business?.phone_enabled&&<p className="mb-2">{phone}</p>}{email&&business?.email_enabled&&<p>{email}</p>}</div>
      </div>
      <p className="mx-auto mt-6 max-w-6xl border-t border-charcoal-foreground/10 px-5 pt-4 text-center text-xs text-charcoal-foreground/60 sm:px-8">© 2026 {displayName}. All rights reserved.</p>
    </footer>
    </main>
  );
}

async function supabasePublicSettings(): Promise<PublicBusiness | null> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.rpc("get_public_business_profile");
  if (error || !data) return null;
  return data as unknown as PublicBusiness;
}
