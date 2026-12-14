import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export function PushNotificationBanner() {
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [dismissed, setDismissed] = useState(false);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    setSupported(true);
    setPermission(Notification.permission);
    try {
      setDismissed(sessionStorage.getItem("sbr_notifications_dismissed") === "true");
    } catch {
      // If session storage is unavailable, keep the prompt available.
    }
  }, []);

  if (!supported || permission === "granted" || dismissed) return null;

  async function handleEnable() {
    if (!("Notification" in window)) return;
    setRequesting(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);

      if (result === "granted") {
        if ("serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.ready;
          await registration.showNotification("Smart Browsers Notifications Active", {
            body: "Notifications are enabled on this device.",
            icon: "/smart-browsers-icon.svg",
            badge: "/smart-browsers-icon.svg",
            vibrate: [200, 100, 200],
            data: { url: "/app/wallet" },
          });
        }
        toast.success("Notifications enabled!");
      } else if (result === "denied") {
        toast.error("Notifications are blocked. You can enable them in your browser's site settings.");
      }
    } catch {
      toast.error("Could not enable notifications. Please try again.");
    } finally {
      setRequesting(false);
    }
  }

  function handleDismiss() {
    setDismissed(true);
    try {
      sessionStorage.setItem("sbr_notifications_dismissed", "true");
    } catch {
      // Dismiss for this component session even if storage is unavailable.
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Bell className="size-4 animate-bounce" />
          </div>
          <div>
            <p className="text-sm font-semibold">Enable Instant Phone Alerts</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Get alerts when your wallet is credited or a service update arrives.
            </p>
          </div>
        </div>
        <button type="button" onClick={handleDismiss} className="text-muted-foreground hover:text-foreground" aria-label="Dismiss notification prompt">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={handleEnable} disabled={requesting} className="gap-1.5 text-xs">
          <Check className="size-3.5" />
          {requesting ? "Enabling…" : "Turn on Notifications"}
        </Button>
        <button type="button" onClick={handleDismiss} className="px-2 py-1 text-xs text-muted-foreground hover:underline">
          Not now
        </button>
      </div>
    </div>
  );
}
