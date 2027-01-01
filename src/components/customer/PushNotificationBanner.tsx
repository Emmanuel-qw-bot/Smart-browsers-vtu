import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

// Smart Browsers VAPID public key. The matching private key must remain server-side.
const VAPID_PUBLIC_KEY =
  "BLlY1bytNbDkCjYQPMG1BYC2hlOlVz7tQP7IXGsQoNTspcCHz3ufHsCi2H8AKpH7fN5jM2mm4dCUgBvD1QmHcv0";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null) {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return window.btoa(binary);
}

export function PushNotificationBanner() {
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [dismissed, setDismissed] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [needsRegistration, setNeedsRegistration] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkSupportAndSubscription() {
      if (
        typeof window === "undefined" ||
        !("Notification" in window) ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) return;

      setSupported(true);
      setPermission(Notification.permission);

      try {
        setDismissed(sessionStorage.getItem("sbr_notifications_dismissed") === "true");
      } catch {
        // Keep the prompt available if session storage is unavailable.
      }

      if (Notification.permission === "granted") {
        try {
          const registration = await navigator.serviceWorker.ready;
          const subscription = await registration.pushManager.getSubscription();
          if (active) setNeedsRegistration(!subscription);
        } catch {
          if (active) setNeedsRegistration(true);
        }
      }
    }

    void checkSupportAndSubscription();
    return () => { active = false; };
  }, []);

  if (!supported || dismissed || (permission === "granted" && !needsRegistration)) {
    return null;
  }

  async function handleEnable() {
    setRequesting(true);
    try {
      const result = permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
      setPermission(result);

      if (result !== "granted") {
        if (result === "denied") toast.error("Notifications blocked in Chrome settings.");
        return;
      }

      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        toast.error("Please sign in before registering this phone for notifications.");
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }

      const p256dh = arrayBufferToBase64(subscription.getKey("p256dh"));
      const auth = arrayBufferToBase64(subscription.getKey("auth"));
      if (!p256dh || !auth) {
        throw new Error("This browser did not provide the required push encryption keys.");
      }

      const { error: saveError } = await (supabase.from("push_subscriptions" as any) as any).upsert(
        {
          user_id: user.id,
          endpoint: subscription.endpoint,
          p256dh,
          auth,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      );

      if (saveError) throw saveError;

      setNeedsRegistration(false);
      toast.success("Notifications enabled and this phone registered!");
      await registration.showNotification("Smart Browsers Notifications Active", {
        body: "This phone is registered for Smart Browsers alerts.",
        icon: "/smart-browsers-icon.svg",
        badge: "/smart-browsers-icon.svg",
        ...{ vibrate: [200, 100, 200] },
        data: { url: "/app/wallet" },
      });
    } catch (err) {
      console.error("Push notification registration failed:", err);
      toast.error("Could not register this phone. Please try again.");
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
              Register this phone to receive status-bar alerts for wallet and service updates.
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
          {requesting ? "Registering…" : permission === "granted" ? "Register This Phone" : "Turn on Notifications"}
        </Button>
        <button type="button" onClick={handleDismiss} className="px-2 py-1 text-xs text-muted-foreground hover:underline">
          Not now
        </button>
      </div>
    </div>
  );
}
