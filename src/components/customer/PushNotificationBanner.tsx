import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

import { useServerFn } from "@tanstack/react-start";
import { getPushConfiguration } from "@/lib/push-notifications.functions";
import { notificationWorker, pushKeyBytes, subscriptionMatchesKey } from "@/lib/push-registration";

function arrayBufferToBase64(buffer: ArrayBuffer | null) {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return window.btoa(binary);
}

async function savePhoneSubscription(subscription: PushSubscription) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error("Please sign in before registering this phone for notifications.");
  const p256dh = arrayBufferToBase64(subscription.getKey("p256dh"));
  const auth = arrayBufferToBase64(subscription.getKey("auth"));
  if (!p256dh || !auth) throw new Error("This browser cannot register phone alerts. Try Chrome on your phone.");
  const { error } = await (supabase.from("push_subscriptions" as any) as any).upsert({
    user_id: user.id, endpoint: subscription.endpoint, p256dh, auth, updated_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (error) throw new Error("Permission is allowed, but this phone could not be saved. Sign in again and tap Register This Phone.");
}

export function PushNotificationBanner() {
  const getConfiguration = useServerFn(getPushConfiguration);
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [dismissed, setDismissed] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [needsRegistration, setNeedsRegistration] = useState(true);
  const [registrationError, setRegistrationError] = useState("");
  const [justEnabled, setJustEnabled] = useState(false);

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
          const config = await getConfiguration();
          if (!config.publicKey) throw new Error(config.error);
          const registration = await notificationWorker();
          const subscription = await registration.pushManager.getSubscription();
          if (subscription && subscriptionMatchesKey(subscription, config.publicKey)) {
            // Browser permission alone is not proof that this account's subscription was saved.
            await savePhoneSubscription(subscription);
            if (active) setNeedsRegistration(false);
          } else if (active) {
            setNeedsRegistration(true);
          }
        } catch (error) {
          if (active) {
            setNeedsRegistration(true);
            setRegistrationError(error instanceof Error ? error.message : "Please register this phone again.");
          }
        }
      }
    }

    void checkSupportAndSubscription();
    return () => { active = false; };
  }, [getConfiguration]);

  if (!supported || dismissed || (permission === "granted" && !needsRegistration && !justEnabled)) {
    return null;
  }

  async function handleEnable() {
    if (requesting) return;
    setRequesting(true);
    setRegistrationError("");
    try {
      const result = permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
      setPermission(result);

      if (result !== "granted") {
        if (result === "denied") toast.error("Notifications blocked in Chrome settings.");
        return;
      }

      const config = await getConfiguration();
      if (!config.publicKey) throw new Error(config.error);
      const registration = await notificationWorker();
      let subscription = await registration.pushManager.getSubscription();
      let oldEndpoint: string | null = null;
      if (subscription && !subscriptionMatchesKey(subscription, config.publicKey)) {
        oldEndpoint = subscription.endpoint;
        if (!await subscription.unsubscribe()) throw new Error("Could not renew this phone registration. Reload and try again.");
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: new Uint8Array(pushKeyBytes(config.publicKey)).buffer,
        });
      }
      await savePhoneSubscription(subscription);
      if (oldEndpoint && oldEndpoint !== subscription.endpoint) {
        // RLS limits cleanup to the signed-in owner's old registration.
        await (supabase.from("push_subscriptions" as any) as any).delete().eq("endpoint", oldEndpoint);
      }

      setNeedsRegistration(false);
      setJustEnabled(true);
      toast.success("Notifications enabled and this phone registered!");
      // This local confirmation is not a remote-delivery test.
      await registration.showNotification("Smart Browsers Notifications Active", {
        body: "This phone is registered for Smart Browsers alerts.",
        icon: "/smart-browsers-icon.svg",
        badge: "/smart-browsers-icon.svg",
        ...{ vibrate: [200, 100, 200] },
        data: { url: "/app/wallet" },
      });
    } catch (err) {
      setNeedsRegistration(true);
      const message = err instanceof Error ? err.message : "Could not register this phone. Please try again.";
      setRegistrationError(message);
      toast.error(message);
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

  if (justEnabled) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-primary/10 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Check className="size-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-primary">Notifications turned on</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                This phone is registered. You will get alerts for new data drops and wallet updates.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setJustEnabled(false)}
            className="px-2 py-1 text-xs font-medium text-primary hover:underline"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Bell className="size-4 animate-bounce" />
          </div>
          <div>
            <p className="text-sm font-semibold">Turn on Phone Alerts</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tap the button below, then tap <strong>Allow</strong> when Chrome asks so you never miss cheap data drops or wallet updates.
            </p>
          </div>
        </div>
        <button type="button" onClick={handleDismiss} className="text-muted-foreground hover:text-foreground" aria-label="Dismiss notification prompt">
          <X className="size-4" />
        </button>
      </div>

      {registrationError && <p role="alert" className="mt-2 text-xs text-destructive">{registrationError}</p>}
      {permission === "denied" && <p className="mt-2 text-xs text-muted-foreground">Notifications are blocked. Allow them in your browser's site settings, then reload.</p>}
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={handleEnable} disabled={requesting || permission === "denied"} className="gap-1.5 text-xs">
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
