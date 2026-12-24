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
    return () => window.clearInterval(timer);
  }, []);

  const campaign = query.data;
  if (query.isLoading || query.error || !campaign ||
      new Date(campaign.ends_at).getTime() <= now ||
      Number(campaign.claimed_slots) >= Number(campaign.total_slots)) return null;

  const left = Number(campaign.total_slots) - Number(campaign.claimed_slots);
  const discount = Math.max(0, Math.round((1 - Number(campaign.promo_price_kobo) / Number(campaign.normal_price_kobo)) * 100));

  async function submitPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaign || busy) return;
    setBusy(true);
    try {
      const normalizedPhoneKey = phoneRequestKey(phone);
      const requestId = requestKey && requestKey.campaignId === campaign.id && requestKey.phone === normalizedPhoneKey
        ? requestKey.id
        : crypto.randomUUID();
      setRequestKey({ id: requestId, campaignId: campaign.id, phone: normalizedPhoneKey });
      const result = await purchase({
        data: {
          campaignId: campaign.id,
          phone,
          requestId,
        },
      });
      if (result.status === "delivered") {
        toast.success(result.message);
        setRequestKey(null);
        setOpen(false);
        setPhone("");
      } else if (result.status === "pending") {
        toast.warning(result.message);
        setOpen(false);
      } else {
        toast.error(result.message);
        setRequestKey(null);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["active-data-campaign"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["data-wallet"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not complete this purchase.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="campaign-banner-frame">
    <section className="campaign-banner-compact wallet-heartbeat wallet-shine relative overflow-hidden rounded-3xl border border-emerald-300/40 bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-4 text-white shadow-lg sm:p-5">
      <div className="campaign-banner-orb pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-lime-200/15 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wide">
          <Flame className="size-4" /> DATA FLASH SALE
        </div>
        <div className="flex items-center gap-1 text-xs text-white/85">
          <svg className="campaign-clock size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <g>
              <path d="M12 6v6l4 2" />
              <animateTransform
                attributeName="transform"
                attributeType="XML"
                type="rotate"
                from="0 12 12"
                to="360 12 12"
                dur="2.6s"
                repeatCount="indefinite"
              />
            </g>
          </svg> {remainingTime(campaign.ends_at, now)}
        </div>
      </div>
      <div className="relative mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">{campaign.network_name} · Limited slots</p>
          <h2 className="mt-1 text-2xl font-black leading-tight">{campaign.plan_name}</h2>
          <p className="mt-1 text-sm text-white/85">{campaign.plan_size_mb >= 1024 ? `${(campaign.plan_size_mb / 1024).toFixed(campaign.plan_size_mb % 1024 ? 1 : 0)}GB` : `${campaign.plan_size_mb}MB`} data bundle</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-2xl font-extrabold">{naira(campaign.promo_price_kobo)}</span>
            <span className="text-base font-semibold text-white/95 line-through decoration-white decoration-2">{naira(campaign.normal_price_kobo)}</span>
            {discount > 0 && <span className="rounded-full bg-lime-300 px-2 py-1 text-[11px] font-black text-emerald-950">{discount}% OFF</span>}
          </div>
        </div>
        <div className="flex max-w-56 items-center justify-self-end gap-3 text-right text-3xl font-extrabold leading-tight text-white">
          <Gift className="size-8 shrink-0" />
          <span>{left} of {campaign.total_slots} slots left</span>
        </div>
        <Button onClick={() => setOpen((value) => !value)} className="col-span-2 w-full bg-white font-bold text-emerald-800 hover:bg-emerald-50">
          {open ? "Close" : campaign.promo_unlocked ? "Grab this deal" : "How to unlock"}
        </Button>
      </div>
      {open && (
        campaign.promo_unlocked ? (
          <form onSubmit={submitPurchase} className="relative mt-4 space-y-3 rounded-2xl border border-white/20 bg-black/10 p-3 sm:p-4">
            <label className="block text-sm font-semibold" htmlFor="data-campaign-phone">Recipient phone number</label>
            <div className="flex gap-2">
              <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/15"><Smartphone className="size-5" /></div>
              <Input id="data-campaign-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="08012345678" value={phone} onChange={(event) => setPhone(event.target.value)} required minLength={10} maxLength={20} className="border-white/25 bg-white text-foreground placeholder:text-muted-foreground" />
            </div>
            <p className="text-xs text-white/80">Your Data Promo is unlocked. The promo price will be deducted from your Data Wallet. Your unused wallet balance remains available.</p>
            <Button type="submit" disabled={busy || !phone.trim()} className="w-full bg-lime-300 font-bold text-emerald-950 hover:bg-lime-200">
              {busy ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing…</> : `Buy for ${naira(campaign.promo_price_kobo)}`}
            </Button>
          </form>
        ) : (
          <div className="relative mt-4 space-y-3 rounded-2xl border border-white/20 bg-black/10 p-3 sm:p-4">
            <p className="text-sm text-white">Fund your Data Wallet with at least ₦2,000 in one day to unlock this offer. Once unlocked, it stays available for this campaign until you use it.</p>
            <Link to="/app/$section" params={{ section: "wallet" }} className="inline-flex w-full items-center justify-center rounded-xl bg-white px-4 py-3 text-sm font-bold text-emerald-800">Open Wallet</Link>
          </div>
        )
      )}
    </section>
    </div>
  );
}
