import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function InstallAppButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setIsStandalone(true);
      return;
    }

    const handler = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (isStandalone || !deferredPrompt) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") setDeferredPrompt(null);
  }

  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-950/30 p-3 text-emerald-200 backdrop-blur-sm">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
          <Download className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-emerald-100">Get the Smart Browsers App</p>
          <p className="text-[11px] text-emerald-300/80">Install on your phone for 1-tap access</p>
        </div>
      </div>
      <Button
        size="sm"
        onClick={handleInstall}
        className="shrink-0 rounded-xl bg-emerald-500 font-semibold text-emerald-950 hover:bg-emerald-400"
      >
        Install 📲
      </Button>
    </div>
  );
}
