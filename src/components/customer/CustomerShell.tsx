import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { Bell, Menu, UserCircle, X } from "lucide-react";
import { Footer } from "@/components/shared/Footer";
import { customerNav, customerBottomNav } from "@/config/navigation";
import { LogoMark } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { FloatingSupportButton } from "@/components/customer/FloatingSupportButton";

export function CustomerShell({ children }: { children: ReactNode }) {
  const { section } = useParams({ strict: false }) as { section?: string };
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  useEffect(() => { let channel: any; let poll: number | undefined; let alive = true; (async () => { const {data:userData}=await supabase.auth.getUser(); const userId=userData.user?.id; if(!userId||!alive)return; const refresh=async()=>{const {count,error}=await supabase.from("user_notifications" as any).select("id",{count:"exact",head:true}).is("read_at",null);if(!error&&alive)setUnreadCount(count??0);}; await refresh(); poll=window.setInterval(refresh,30000); channel = supabase
        .channel("notification-count")
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "user_notifications",
            filter: "user_id=eq." + userId,
          },
          (payload: any) => {
            void refresh();
            if (
              payload.eventType === "INSERT" &&
              typeof window !== "undefined" &&
              "Notification" in window &&
              Notification.permission === "granted" &&
              "serviceWorker" in navigator
            ) {
              void navigator.serviceWorker.ready.then((registration) =>
                registration.showNotification(payload.new?.title || "Smart Browsers Alert", {
                  body: payload.new?.message || "You have a new update.",
                  icon: "/smart-browsers-icon.svg",
                  badge: "/smart-browsers-icon.svg",
                  ...{ vibrate: [200, 100, 200] },
                  data: { url: payload.new?.action_path || "/app/notifications" },
                })
              ).catch(() => {
                // Keep realtime in-app updates working if the OS notification fails.
              });
            }
          },
        )
        .subscribe(); })(); return()=>{alive=false;window.clearInterval(poll);if(channel)supabase.removeChannel(channel);}; },[]);
  useEffect(() => {
    let timer: number | undefined;
    let alive = true;
    let userId: string | undefined;
    const heartbeat = async () => {
      if (!alive || document.visibilityState !== "visible") return;
      if (!userId) {
        const { data } = await supabase.auth.getUser();
        userId = data.user?.id;
      }
      if (!userId || !alive) return;
      const now = new Date().toISOString();
      await (supabase.from("customer_activity" as any) as any).upsert(
        { user_id: userId, last_seen: now, updated_at: now },
        { onConflict: "user_id" },
      );
    };
    void heartbeat();
    timer = window.setInterval(heartbeat, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") void heartbeat(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);
  const bottom = customerNav.filter((n) => customerBottomNav.includes(n.slug));

  const NavList = ({ onPick }: { onPick?: () => void }) => (
    <nav className="space-y-1">
      {customerNav.map((n) => (
        <Link
          key={n.slug}
          to="/app/$section"
          params={{ section: n.slug }}
          onClick={onPick}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-accent",
            section === n.slug && "bg-primary text-primary-foreground hover:bg-primary",
          )}
        >
          <n.icon className="size-4" /> {n.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background font-sans">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r bg-card p-4 lg:flex">
        <Link to="/" className="mb-6 px-2"><LogoMark /></Link>
        <div className="flex-1 overflow-y-auto"><NavList /></div>
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-card/90 px-4 py-3 backdrop-blur lg:ml-64">
        <span className="lg:hidden"><LogoMark /></span>
        <span className="hidden text-sm text-muted-foreground lg:block">Welcome to Smart Browsers</span>
        <div className="flex gap-2">
          <Link to="/app/$section" params={{ section: "notifications" }} aria-label="Notifications" className="relative grid size-10 place-items-center rounded-full bg-muted">
            <Bell className="size-5" />{unreadCount>0&&<span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-[10px] font-bold leading-4 text-white">{unreadCount>99?"99+":unreadCount}</span>}
          </Link>
          <Link to="/app/$section" params={{ section: "account" }} aria-label="My account" className="grid size-10 place-items-center rounded-full bg-muted">
            <UserCircle className="size-5" />
          </Link>
        </div>
      </header>

      <main className="px-4 pb-24 pt-5 lg:ml-64 lg:px-8 lg:pb-4">{children}<Footer className="mt-6" /></main>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        {bottom.map((n) => (
          <Link key={n.slug} to="/app/$section" params={{ section: n.slug }}
            className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground", section === n.slug && "text-primary")}>
            <n.icon className="size-5" /> {n.label.replace("Buy ", "")}
          </Link>
        ))}
        <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground">
          <Menu className="size-5" /> More
        </button>
      </nav>

      <FloatingSupportButton />

      {open && (
        <div className="fixed inset-0 z-40 bg-charcoal/50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl bg-card p-5 animate-rise" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <span className="font-display text-lg font-semibold">Menu</span>
              <button onClick={() => setOpen(false)} aria-label="Close menu" className="grid size-9 place-items-center rounded-full bg-muted"><X className="size-4" /></button>
            </div>
            <NavList onPick={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
