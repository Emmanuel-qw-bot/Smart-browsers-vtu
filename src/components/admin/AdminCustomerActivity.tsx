import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { FormMessage } from "@/components/auth/AuthLayout";
import { Activity, Clock3, Users } from "lucide-react";

type ActivityRow = {
  user_id: string;
  last_seen: string;
  profiles: { full_name: string | null; username: string | null; email: string | null } | null;
};

const ONLINE_WINDOW_MS = 3 * 60 * 1000;

function formatLastSeen(value: string) {
  const date = new Date(value);
  const delta = Math.max(0, Date.now() - date.getTime());
  if (delta < 60_000) return "Just now";
  if (delta < 60 * 60_000) return `${Math.floor(delta / 60_000)} min ago`;
  if (delta < 24 * 60 * 60_000) return `${Math.floor(delta / 3_600_000)} hr ago`;
  return date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}

export function AdminCustomerActivity() {
  const query = useQuery({
    queryKey: ["admin", "customer-activity"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("customer_activity" as any) as any)
        .select("user_id,last_seen,profiles(full_name,username,email)")
        .order("last_seen", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as ActivityRow[];
    },
    refetchInterval: 30_000,
  });

  if (query.isLoading) return <div className="h-40 animate-pulse rounded-2xl bg-card" />;
  if (query.error) return <FormMessage>Couldn't load customer activity. Check that the customer activity migration has been applied.</FormMessage>;

  const rows = query.data ?? [];
  const now = Date.now();
  const online = rows.filter((row) => now - new Date(row.last_seen).getTime() <= ONLINE_WINDOW_MS);
  const activeToday = rows.filter((row) => now - new Date(row.last_seen).getTime() <= 24 * 60 * 60 * 1000);
  const [search, setSearch] = [undefined, undefined] as never;
  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border bg-card p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Activity className="size-4 text-emerald-500" /> Online now</p><p className="mt-1 text-2xl font-bold">{online.length.toLocaleString()}</p><p className="text-xs text-muted-foreground">Active in last 3 minutes</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-4" /> Active today</p><p className="mt-1 text-2xl font-bold">{activeToday.length.toLocaleString()}</p><p className="text-xs text-muted-foreground">Seen in the last 24 hours</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Users className="size-4" /> Activity records</p><p className="mt-1 text-2xl font-bold">{rows.length.toLocaleString()}</p><p className="text-xs text-muted-foreground">Latest 500 customers with activity</p></div>
      </div>
      <div className="rounded-xl border bg-card p-3 text-xs text-muted-foreground">Online status is approximate: customers are shown online while their signed-in browser has sent a heartbeat within the last 3 minutes. Refreshes automatically every 30 seconds.</div>
      {rows.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No customer activity recorded yet. Activity appears after customers sign in and use the site.</div> : <div className="overflow-x-auto rounded-2xl bg-card shadow-soft"><table className="w-full min-w-[560px] text-left text-sm"><thead className="bg-muted text-xs text-muted-foreground"><tr>{["Status","Customer","Username","Last seen"].map((heading)=><th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>{rows.map((row)=>{const isOnline=now-new Date(row.last_seen).getTime()<=ONLINE_WINDOW_MS;return <tr key={row.user_id} className="border-t"><td className="px-4 py-3"><span className="inline-flex items-center gap-2"><span className={`size-2.5 rounded-full ${isOnline?"bg-emerald-500":"bg-muted-foreground/40"}`} />{isOnline?"Online":"Offline"}</span></td><td className="px-4 py-3 font-medium">{row.profiles?.full_name||"Customer"}</td><td className="px-4 py-3">{row.profiles?.username?`@${row.profiles.username}`:"—"}</td><td className="px-4 py-3 text-muted-foreground">{formatLastSeen(row.last_seen)}</td></tr>})}</tbody></table></div>}
    </section>
  );
}
