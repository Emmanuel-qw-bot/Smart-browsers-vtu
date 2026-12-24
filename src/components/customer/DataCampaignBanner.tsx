import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Flame, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getActiveCampaign, purchaseCampaignData } from "@/lib/campaign.functions";

const naira = (kobo: number) =>
  "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });

function phoneRequestKey(value: string) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) digits = "0" + digits.slice(3);
  if (digits.length === 10) digits = "0" + digits;
  return digits;
}

export function DataCampaignBanner() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["active-data-campaign"],
    queryFn: () => getActiveCampaign(),
    refetchInterval: 20_000,
  });
  const purchase = useServerFn(purchaseCampaignData);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestKey, setRequestKey] = useState<{ id: string; campaignId: string; phone: string } | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  const campaigns = query.data ?? [];
  const campaign = campaigns.find((item: any) => item.id === selectedCampaignId) ?? campaigns[0] ?? null;
  if (query.isLoading || query.error || !campaign) return null;

  const left = Math.max(0, Number(campaign.total_slots) - Number(campaign.claimed_slots));

  async function submitPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaign || busy) return;
    setBusy(true);
    try {
      const normalizedPhoneKey = phoneRequestKey(phone);
      const requestId =
        requestKey && requestKey.campaignId === campaign.id && requestKey.phone === normalizedPhoneKey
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
        queryClient.invalidateQueries({ queryKey: ["wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["data-wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["paymentpoint", "pending-wallet-allocations"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not complete this purchase.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border border-emerald-300/50 bg-gradient-to-r from-emerald-700 via-green-700 to-teal-800 px-3 py-2.5 text-white shadow-sm sm:px-4">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white/15">
          <Flame className="size-4 text-lime-200" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[9px] font-extrabold uppercase tracking-wider text-emerald-100">
            Data promo · {campaign.network_name}
          </p>
          <p className="truncate text-sm font-extrabold leading-tight">
            {campaign.plan_name} · {campaign.plan_size_mb >= 1024
              ? `${(campaign.plan_size_mb / 1024).toFixed(campaign.plan_size_mb % 1024 ? 1 : 0)}GB`
              : `${campaign.plan_size_mb}MB`} · {naira(campaign.promo_price_kobo)}
            <span className="ml-1 text-[10px] font-semibold text-white/75 line-through">{naira(campaign.normal_price_kobo)}</span>
          </p>
          <p className="text-[10px] text-white/75">
            {left} slots left · {campaign.promo_unlocked
              ? "Unlocked for you"
              : "Transfer ₦2,000+ to Data Wallet in one day to unlock"}
          </p>
          {campaigns.length > 1 && (
            <label className="mt-2 flex items-center gap-2 text-[10px] font-semibold text-white/90">
              Network
              <select
                value={campaign.id}
                onChange={(event) => {
                  setSelectedCampaignId(event.target.value);
                  setPhone("");
                  setRequestKey(null);
                }}
                className="max-w-[150px] rounded-lg border border-white/25 bg-white px-2 py-1.5 text-xs font-semibold text-emerald-950"
              >
                {campaigns.map((item: any) => (
                  <option key={item.id} value={item.id}>
                    {item.network_name} · {item.plan_name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="shrink-0 rounded-xl bg-lime-300 px-3 py-2 text-xs font-extrabold text-emerald-950 hover:bg-lime-200"
        >
          {open ? "Close" : campaign.promo_unlocked ? "Claim" : "Details"}
        </button>
      </div>

      {open && (
        campaign.promo_unlocked ? (
          <form onSubmit={submitPurchase} className="mt-3 space-y-3 rounded-xl border border-white/20 bg-black/10 p-3">
            <label className="block text-xs font-semibold" htmlFor="data-campaign-phone">
              Recipient phone number
            </label>
            <Input
              id="data-campaign-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="08012345678"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
              minLength={10}
              maxLength={20}
              className="border-white/25 bg-white text-foreground placeholder:text-muted-foreground"
            />
            <p className="text-[11px] text-white/80">
              Your promo is unlocked. The price will be deducted from your Data Wallet; unused funds remain available.
            </p>
            <Button
              type="submit"
              disabled={busy || !phone.trim()}
              className="w-full bg-lime-300 font-bold text-emerald-950 hover:bg-lime-200"
            >
              {busy
                ? <><Loader2 className="mr-2 size-4 animate-spin" /> Processing…</>
                : `Buy for ${naira(campaign.promo_price_kobo)}`}
            </Button>
          </form>
        ) : (
          <div className="mt-3 rounded-xl border border-white/20 bg-black/10 p-3">
            <p className="text-xs text-white">
              Make successful transfers totaling ₦2,000+ into your Data Wallet in one day (before the 0.5% funding fee). Once unlocked, this offer stays available until you use it, while the campaign is active.
            </p>
            <Link
              to="/app/$section"
              params={{ section: "wallet" }}
              className="mt-2 inline-flex rounded-lg bg-white px-3 py-2 text-xs font-bold text-emerald-800"
            >
              Open Wallet
            </Link>
          </div>
        )
      )}
    </section>
  );
}
