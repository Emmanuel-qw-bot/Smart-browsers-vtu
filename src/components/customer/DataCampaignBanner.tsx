import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Flame, Gift, Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getActiveCampaign, purchaseCampaignData } from "@/lib/campaign.functions";

const naira = (kobo: number) => "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });

function phoneRequestKey(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) digits = "0" + digits.slice(3);
  if (digits.length === 10) digits = "0" + digits;
  return digits;
}

function remainingTime(target: string, now: number) {
  const ms = new Date(target).getTime() - now;
  if (ms <= 0) return "Ended";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return days ? `${days}d ${hours}h left` : `${hours}h ${minutes}m left`;
}

export function DataCampaignBanner() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["active-data-campaign"],
    queryFn: () => getActiveCampaign(),
    refetchInterval: 20_000,
  });
  const purchase = useServerFn(purchaseCampaignData);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestKey, setRequestKey] = useState<{ id: string; campaignId: string; phone: string } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return (
    <section className="relative overflow-hidden rounded-2xl border border-emerald-300/50 bg-gradient-to-r from-emerald-700 via-green-700 to-teal-800 px-3 py-2.5 text-white shadow-sm sm:px-4">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white/15">
          <Flame className="size-4 text-lime-200" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-100">Data promo · {campaign.network_name}</p>
          <p className="truncate text-sm font-extrabold leading-tight">
            {campaign.plan_name} · {campaign.plan_size_mb >= 1024 ? `${(campaign.plan_size_mb / 1024).toFixed(campaign.plan_size_mb % 1024 ? 1 : 0)}GB` : `${campaign.plan_size_mb}MB`} · {naira(campaign.promo_price_kobo)}
          </p>
          <p className="text-[10px] text-white/75">{left} slots left · {campaign.promo_unlocked ? "Unlocked for you" : "Fund Data Wallet ₦2,000+ in one day to unlock"}</p>
        </div>
        <button type="button" onClick={() => setOpen((value) => !value)} className="shrink-0 rounded-xl bg-lime-300 px-3 py-2 text-xs font-extrabold text-emerald-950 hover:bg-lime-200">
          {open ? "Close" : campaign.promo_unlocked ? "Claim" : "Details"}
        </button>
      </div>
      {open && (
        campaign.promo_unlocked ? (
          <form onSubmit={submitPurchase} className="mt-3 space-y-3 rounded-xl border border-white/20 bg-black/10 p-3">
            <label className="block text-xs font-semibold" htmlFor="data-campaign-phone">Recipient phone number</label>
            <Input id="data-campaign-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="08012345678" value={phone} onChange={(event) => setPhone(event.target.value)} required minLength={10} maxLength={20} className="border-white/25 bg-white text-foreground placeholder:text-muted-foreground" />
            <p className="text-[11px] text-white/80">Your promo is unlocked. The price will be deducted from your Data Wallet; unused funds remain available.</p>
            <Button type="submit" disabled={busy || !phone.trim()} className="w-full bg-lime-300 font-bold text-emerald-950 hover:bg-lime-200">
              {busy ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing…</> : `Buy for ${naira(campaign.promo_price_kobo)}`}
            </Button>
          </form>
        ) : (
          <div className="mt-3 rounded-xl border border-white/20 bg-black/10 p-3">
            <p className="text-xs text-white">Fund your Data Wallet with at least ₦2,000 in one day. Once unlocked, this offer stays available until you use it, while the campaign is active.</p>
            <Link to="/app/$section" params={{ section: "wallet" }} className="mt-2 inline-flex rounded-lg bg-white px-3 py-2 text-xs font-bold text-emerald-800">Open Wallet</Link>
          </div>
        )
      )}
    </section>
  );
}
}
