import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bell, Radio, Send, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  broadcastPushNotification,
  getAdminPushStats,
  testMyPushNotification,
} from "@/lib/push-notifications.functions";

export function AdminPushBroadcast() {
  const queryClient = useQueryClient();
  const getStats = useServerFn(getAdminPushStats);
  const testPush = useServerFn(testMyPushNotification);
  const broadcastPush = useServerFn(broadcastPushNotification);
  const stats = useQuery({
    queryKey: ["admin", "push-stats"],
    queryFn: () => getStats(),
  });

  const [testing, setTesting] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [targetUrl, setTargetUrl] = useState("/app/dashboard");

  async function handleTest() {
    setTesting(true);
    try {
      const result = await testPush();
      if (result.sent > 0) {
        toast.success(`Test alert sent to ${result.sent} of ${result.total} registered phone(s).`);
      } else {
        toast.error("The push service could not deliver to your registered phone. Check the VAPID secrets and subscription.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send test notification.");
    } finally {
      setTesting(false);
    }
  }

  async function handleBroadcast(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error("Enter a notification title and message.");
      return;
    }
    setBroadcasting(true);
    try {
      const result = await broadcastPush({
        data: { title: title.trim(), body: message.trim(), url: targetUrl.trim() || "/app/dashboard" },
      });
      toast.success(`Broadcast processed: ${result.delivered} of ${result.total} phones accepted it.`);
      if (result.expired) toast.info(`${result.expired} expired device subscription(s) were removed.`);
      setTitle("");
      setMessage("");
      await queryClient.invalidateQueries({ queryKey: ["admin", "push-stats"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Broadcast failed.");
    } finally {
      setBroadcasting(false);
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border bg-card p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><Radio className="size-5" /></div>
          <div>
            <h2 className="font-semibold">Phone Push Notifications</h2>
            <p className="text-xs text-muted-foreground">Send alerts to registered customer phones, including when the site is not open.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-xs">
          <Smartphone className="size-4 text-primary" />
          <span><strong>{stats.data?.registeredDevices ?? "—"}</strong> registered device(s)</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
        <div>
          <p className="text-sm font-medium">Test your admin phone</p>
          <p className="text-xs text-muted-foreground">Register this phone from your customer dashboard first.</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={handleTest} disabled={testing} className="gap-2">
          <Bell className="size-4" />{testing ? "Sending…" : "Send Test Push"}
        </Button>
      </div>

      <form onSubmit={handleBroadcast} className="space-y-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground" htmlFor="push-title">Notification title</label>
          <Input id="push-title" className="mt-1" placeholder="e.g. Smart Browsers service update" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} required />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground" htmlFor="push-message">Message</label>
          <Textarea id="push-message" className="mt-1 resize-none" placeholder="Write a short message for customers…" value={message} onChange={(event) => setMessage(event.target.value)} rows={3} maxLength={200} required />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground" htmlFor="push-url">Tap action path</label>
          <Input id="push-url" className="mt-1 font-mono text-xs" value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} maxLength={300} placeholder="/app/dashboard" />
          <p className="mt-1 text-[11px] text-muted-foreground">Use a same-site path such as /app/buy-data or /app/wallet.</p>
        </div>
        <Button type="submit" disabled={broadcasting} className="w-full gap-2 sm:w-auto">
          <Send className="size-4" />{broadcasting ? "Sending broadcast…" : "Broadcast to All Registered Phones"}
        </Button>
      </form>
    </section>
  );
}
