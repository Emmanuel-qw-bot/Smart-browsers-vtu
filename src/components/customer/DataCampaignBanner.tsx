import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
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

function countdownParts(target: string, now: number) {
  const ms = Math.max(0, new Date(target).getTime() - now);
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1_000);
  return [days, hours, minutes, seconds].map((value) => String(value).padStart(2, "0"));
}

function networkLabel(value: string) {
  const normalized = value.trim().toLowerCase();
  if (normalized.includes("mtn")) return "MTN";
  if (normalized.includes("airtel")) return "Airtel";
  if (normalized === "glo" || normalized.includes("globacom")) return "Glo";
  return value;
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
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [requestKey, setRequestKey] = useState<{ id: string; campaignId: string; planId: string; phone: string } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const campaigns = useMemo(() => (query.data ?? []).filter((item: any) =>
    networkLabel(item.network_name) === "MTN" &&
    new Date(item.ends_at).getTime() > now &&
    Number(item.claimed_slots) < Number(item.total_slots)
  ), [query.data, now]);

  const selectedCampaign = campaigns.sort((a: any, b: any) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())[0] ?? null;
  const plans = selectedCampaign?.plans ?? [];
  const selectedPlan = plans.find((plan: any) => plan.id === selectedPlanId) ?? plans[0] ?? null;

  useEffect(() => {
    if (selectedCampaign?.plans?.length && !selectedCampaign.plans.some((plan: any) => plan.id === selectedPlanId)) {
      setSelectedPlanId(selectedCampaign.plans[0].id);
    }
  }, [selectedCampaign?.id, selectedCampaign?.plans?.[0]?.id, selectedPlanId]);

  if (query.isLoading || query.error || !selectedCampaign || !selectedPlan) return null;

  const campaign = selectedCampaign;
  const isComingSoon = new Date(campaign.starts_at).getTime() > now;
  const countdown = countdownParts(isComingSoon ? campaign.starts_at : campaign.ends_at, now);
  const left = Number(campaign.total_slots) - Number(campaign.claimed_slots);
  const discount = Math.max(0, Math.round((1 - Number(selectedPlan.promo_price_kobo) / Number(selectedPlan.normal_price_kobo)) * 100));

  async function submitPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaign || !selectedPlan || busy) return;
    setBusy(true);
    try {
      const normalizedPhoneKey = phoneRequestKey(phone);
      const requestId = requestKey &&
        requestKey.campaignId === campaign.id &&
        requestKey.planId === selectedPlan.id &&
        requestKey.phone === normalizedPhoneKey
        ? requestKey.id
        : crypto.randomUUID();
      setRequestKey({ id: requestId, campaignId: campaign.id, planId: selectedPlan.id, phone: normalizedPhoneKey });
      const result = await purchase({
        data: {
          campaignId: campaign.id,
          campaignPlanId: selectedPlan.id,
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
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not complete this purchase.");
    } finally {
      setBusy(false);
    }
  }

  const sizeLabel = selectedPlan.plan_size_mb >= 1024
    ? `${(selectedPlan.plan_size_mb / 1024).toFixed(selectedPlan.plan_size_mb % 1024 ? 1 : 0)}GB`
    : `${selectedPlan.plan_size_mb}MB`;

  return (
    <div className="campaign-banner-frame">
      <section className="campaign-banner-compact wallet-heartbeat wallet-shine relative overflow-hidden rounded-3xl border border-emerald-300/40 bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-4 text-white shadow-lg sm:p-5">
        <div className="campaign-banner-orb pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-lime-200/15 blur-3xl" />
        <div className="relative flex items-center">
          <div className="flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wide">
            <Flame className="size-4" /> DATA FLASH SALE
          </div>
        </div>
        <div className="relative mt-4 overflow-hidden rounded-2xl border border-yellow-200/35 bg-gradient-to-br from-emerald-950/55 via-teal-950/35 to-emerald-800/30 p-3.5 shadow-inner sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-10 size-36 rounded-full bg-yellow-300/15 blur-2xl" />
          <div className="relative flex items-center">
            <span className="inline-flex items-center rounded-md border border-yellow-200/60 bg-yellow-300 px-3 py-1 text-xs font-black uppercase tracking-widest text-emerald-950 shadow-md">
              {networkLabel(campaign.network_name)} DEAL
            </span>
          </div>
          <div className="relative mt-2 grid grid-cols-[minmax(0,1fr)_224px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 -translate-x-1 text-left">
              <p className="text-xs font-black uppercase tracking-[0.24em] text-emerald-100">{selectedPlan.plan_name}</p>
              <div className="mt-1 text-[3.6rem] font-black italic leading-[0.95] tracking-tight text-transparent bg-gradient-to-b from-yellow-50 via-amber-200 to-amber-500 bg-clip-text drop-shadow-[0_4px_1px_rgba(80,35,0,0.75)] sm:text-7xl">
                {sizeLabel}
              </div>
              <p className="mt-1 text-xs font-bold uppercase tracking-wider text-white/80">DATA FLASH SALE</p>
              <div className="mt-2 flex flex-wrap items-center justify-start gap-x-3 gap-y-1">
                <span className="text-4xl font-black italic leading-none text-transparent bg-gradient-to-b from-yellow-50 via-yellow-300 to-amber-500 bg-clip-text drop-shadow-[0_3px_1px_rgba(80,35,0,0.8)] sm:text-5xl">{naira(selectedPlan.promo_price_kobo)}</span>
                <span className="text-base font-extrabold text-white/75 line-through decoration-rose-300 decoration-2">{naira(selectedPlan.normal_price_kobo)}</span>
              </div>
              {discount > 0 && <span className="mt-2 inline-flex -rotate-2 items-center rounded-md border border-rose-200 bg-gradient-to-r from-rose-700 to-red-600 px-4 py-1.5 text-sm font-black uppercase tracking-wider text-white shadow-lg">SAVE {discount}%</span>}
            </div>
            <aside className="relative z-10 rounded-2xl border border-white/25 bg-white/10 px-3 py-3 text-center shadow-inner sm:px-4 sm:py-4">
              <p className="text-lg font-extrabold uppercase leading-tight tracking-wide text-yellow-100">{isComingSoon ? "Coming soon in" : "Ends in"}</p>
              <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-2">
                {countdown.map((value, index) => <div key={index} className="rounded-lg bg-emerald-950/35 px-2 py-2">
                  <strong className="block text-4xl font-black tabular-nums leading-none sm:text-[40px]">{value}</strong>
                  <span className="mt-1 block text-xs uppercase tracking-wide text-white/80">{["days", "h", "min", "sec"][index]}</span>
                </div>)}
              </div>
            </aside>
          </div>
          <div className="relative mt-2 flex items-center justify-center gap-2 border-t border-white/15 pt-2 text-sm font-bold text-white">
            <Gift className="size-5 text-yellow-200" />
            <span>{left} of {campaign.total_slots} shared slots left</span>
          </div>
        </div>
        <div className="relative mt-3">
          <Button onClick={() => setOpen((value) => !value)} disabled={isComingSoon} className="w-full bg-gradient-to-r from-yellow-200 via-amber-300 to-yellow-400 font-black text-emerald-950 shadow-md hover:brightness-105">
            {isComingSoon ? "Coming soon" : open ? "Close" : "Grab this deal"}
          </Button>
        </div>
        {open && !isComingSoon && (
          <form onSubmit={submitPurchase} className="relative mt-4 space-y-3 rounded-2xl border border-white/20 bg-black/10 p-3 sm:p-4">
            <label className="block text-sm font-semibold" htmlFor="data-campaign-plan">Choose your data plan</label>
            <select id="data-campaign-plan" value={selectedPlan.id} onChange={(event) => setSelectedPlanId(event.target.value)} className="h-11 w-full rounded-xl border border-white/25 bg-white px-3 text-sm font-medium text-foreground" required>
              {plans.map((plan: any) => <option key={plan.id} value={plan.id}>{plan.plan_name} · {plan.plan_size_mb}MB · {naira(plan.promo_price_kobo)}</option>)}
            </select>
            <label className="block text-sm font-semibold" htmlFor="data-campaign-phone">Recipient phone number</label>
            <div className="flex gap-2">
              <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/15"><Smartphone className="size-5" /></div>
              <Input id="data-campaign-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="08012345678" value={phone} onChange={(event) => setPhone(event.target.value)} required minLength={10} maxLength={20} className="border-white/25 bg-white text-foreground placeholder:text-muted-foreground" />
            </div>
            <p className="text-xs text-white/75">Your wallet will be charged {naira(selectedPlan.promo_price_kobo)} once. Delivery is sent to the number entered above. Every plan uses one shared campaign slot.</p>
            <Button type="submit" disabled={busy || !phone.trim()} className="w-full bg-lime-300 font-bold text-emerald-950 hover:bg-lime-200">
              {busy ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing…</> : `Buy for ${naira(selectedPlan.promo_price_kobo)}`}
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
