import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface NetworkStabilityCardProps {
  networkName: string;
}

interface StatusData {
  status_level: "strong" | "moderate" | "congested";
  percentage: number;
  title: string;
  message: string;
}

const DEFAULT_STATUS: StatusData = {
  status_level: "strong",
  percentage: 100,
  title: "Strong Network",
  message: "Network is stable. You can proceed with your purchase.",
};

export function NetworkStabilityCard({ networkName }: NetworkStabilityCardProps) {
  const [status, setStatus] = useState<StatusData>(DEFAULT_STATUS);

  useEffect(() => {
    let active = true;

    async function fetchStatus() {
      const { data, error } = await supabase
        .from("vtu_network_statuses" as any)
        .select("status_level, percentage, title, message")
        .ilike("network_name", networkName)
        .maybeSingle();

      if (active && !error && data) {
        setStatus(data as unknown as StatusData);
      }
    }

    void fetchStatus();
    const interval = window.setInterval(() => void fetchStatus(), 30_000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [networkName]);

  const isStrong = status.status_level === "strong";
  const isModerate = status.status_level === "moderate";
  const iconClass = isStrong
    ? "text-emerald-400"
    : isModerate
      ? "text-amber-400"
      : "text-rose-400";
  const titleClass = isStrong
    ? "text-emerald-400"
    : isModerate
      ? "text-amber-400"
      : "text-rose-400";

  return (
    <div
      className="rounded-2xl border border-slate-700/60 bg-[#1a2333] p-3 text-slate-100 shadow-md"
      role="status"
      aria-live="polite"
      aria-label={`${networkName} network status: ${status.title}, ${status.percentage} percent`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {isStrong ? (
            <CheckCircle2 className={`size-5 shrink-0 ${iconClass}`} />
          ) : isModerate ? (
            <AlertTriangle className={`size-5 shrink-0 ${iconClass}`} />
          ) : (
            <XCircle className={`size-5 shrink-0 ${iconClass}`} />
          )}
          <span className={`text-sm font-bold tracking-tight ${titleClass}`}>
            {status.title}
          </span>
        </div>
        <span className="text-xs font-semibold text-slate-400">
          {status.percentage}%
        </span>
      </div>
      <p className="mt-1 pl-7 text-xs leading-relaxed text-slate-300/90">
        {status.message}
      </p>
    </div>
  );
}
