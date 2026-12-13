import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Gift, Save, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getAdminWelcomeCampaign,
  saveAdminWelcomeCampaign,
} from "@/lib/welcome-airtime.functions";

export function WelcomeAirtimeSettings() {
  const qc = useQueryClient();
  const getCampaign = useServerFn(getAdminWelcomeCampaign);
  const saveCampaign = useServerFn(saveAdminWelcomeCampaign);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "welcome-airtime-campaign"],
    queryFn: () => getCampaign(),
  });

  const [isActive, setIsActive] = useState(true);
  const [totalSlots, setTotalSlots] = useState("25");
  const [amountNaira, setAmountNaira] = useState("100");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) {
      setIsActive(data.is_active);
      setTotalSlots(String(data.total_slots));
      setAmountNaira(String(Math.round(data.airtime_amount_kobo / 100)));
    }
  }, [data]);

  if (isLoading) return <div className="h-44 animate-pulse rounded-2xl bg-card" />;
  if (isError) return <div className="rounded-2xl border bg-card p-5 text-sm text-destructive">Could not load welcome airtime campaign settings. Refresh and try again.</div>;
  if (!data) return <div className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">No welcome airtime campaign has been created yet.</div>;

  const remaining = Math.max(0, data.total_slots - data.claimed_slots);

  async function handleSave() {
    const slots = Number(totalSlots);
    const amount = Number(amountNaira);
    if (!Number.isInteger(slots) || slots < 1 || slots > 5000) {
      toast.error("Total slots must be a whole number between 1 and 5,000.");
      return;
    }
    if (!Number.isInteger(amount) || amount < 50 || amount > 2000) {
      toast.error("Airtime amount must be a whole number between ₦50 and ₦2,000.");
      return;
    }
    if (slots < data.claimed_slots) {
      toast.error("Total slots cannot be lower than the number already claimed.");
      return;
    }

    setSaving(true);
    try {
      await saveCampaign({
        data: {
          id: data.id,
          isActive,
          totalSlots: slots,
          airtimeAmountNaira: amount,
        },
      });
      toast.success("Welcome airtime campaign updated!");
      await qc.invalidateQueries({ queryKey: ["admin", "welcome-airtime-campaign"] });
      await qc.invalidateQueries({ queryKey: ["welcome-airtime-status"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex items-center justify-between border-b pb-3">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600">
            <Gift className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold">Free Airtime Welcome Gift (Live Campaign)</h2>
            <p className="text-xs text-muted-foreground">
              Control campaign availability, slot limit and airtime amount.
            </p>
          </div>
        </div>
      </div>

      <label className="flex items-center justify-between gap-4 rounded-xl bg-muted/40 p-3">
        <span>
          <span className="text-sm font-medium">Campaign Active (ON / OFF)</span>
          <span className="block text-xs text-muted-foreground">
            Turning OFF hides the welcome gift popup for customers.
          </span>
        </span>
        <input
          type="checkbox"
          className="size-5 accent-[var(--color-primary)]"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
          disabled={saving}
        />
      </label>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Total Slots Limit</span>
          <Input
            type="number"
            min={1}
            max={5000}
            step={1}
            value={totalSlots}
            onChange={(e) => setTotalSlots(e.target.value)}
            className="mt-1"
            disabled={saving}
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Airtime Amount (₦)</span>
          <Input
            type="number"
            min={50}
            max={2000}
            step={1}
            value={amountNaira}
            onChange={(e) => setAmountNaira(e.target.value)}
            className="mt-1"
            disabled={saving}
          />
        </label>
      </div>

      <div className="flex items-center justify-between rounded-xl bg-primary/5 p-3 text-xs text-primary">
        <div className="flex items-center gap-2">
          <Users className="size-4" />
          <span>
            <b>{data.claimed_slots}</b> claimed &bull; <b>{remaining}</b> slots remaining
          </span>
        </div>
        <span className="font-mono font-medium">Cap: {data.total_slots}</span>
      </div>

      <Button onClick={handleSave} disabled={saving} className="gap-2">
        <Save className="size-4" />
        {saving ? "Saving…" : "Save Campaign Settings"}
      </Button>
    </div>
  );
}
