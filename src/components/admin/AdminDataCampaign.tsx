import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CalendarClock, Megaphone, Plus, Save, Tag, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteAdminCampaign, getAdminCampaignData, saveAdminCampaign } from "@/lib/campaign.functions";

type CampaignPlanForm = {
  productId: string;
  promoPrice: string;
  normalPrice: string;
};
type CampaignForm = {
  id?: string;
  isActive: boolean;
  providerId: string;
  networkName: string;
  plans: CampaignPlanForm[];
  totalSlots: string;
  startsAt: string;
  endsAt: string;
};

const blankPlan = (): CampaignPlanForm => ({ productId: "", promoPrice: "", normalPrice: "" });
const emptyForm = (): CampaignForm => ({
  isActive: false,
  providerId: "",
  networkName: "",
  plans: [blankPlan()],
  totalSlots: "20",
  startsAt: localDateTime(new Date().toISOString()),
  endsAt: "",
});

const naira = (kobo: number) => "₦" + (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
function campaignNetworkKey(value: string) {
  const name = value.trim().toLowerCase();
  if (name.includes("mtn")) return "MTN";
  if (name.includes("airtel")) return "Airtel";
  if (name === "glo" || name.includes("globacom")) return "Glo";
  return "";
}
function localDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
function defaultExpiry() {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return localDateTime(date.toISOString());
}

export function AdminDataCampaign() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-data-campaigns"],
    queryFn: () => getAdminCampaignData(),
  });
  const save = useServerFn(saveAdminCampaign);
  const deleteCampaign = useServerFn(deleteAdminCampaign);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [form, setForm] = useState<CampaignForm>(() => ({
    ...emptyForm(),
    startsAt: localDateTime(new Date().toISOString()),
    endsAt: defaultExpiry(),
  }));
  const [busy, setBusy] = useState(false);
  const [initialized, setInitialized] = useState(false);

  const providers = query.data?.providers ?? [];
  const products = query.data?.products ?? [];
  const selectedProducts = useMemo(
    () => products.filter((product: any) =>
      product.provider_id === form.providerId &&
      product.active && !product.archived && product.data_plan_id && product.data_size_mb
    ),
    [products, form.providerId],
  );
  const networkOptions = useMemo(
    () => [...new Set<string>(selectedProducts.map((product: any) => campaignNetworkKey(product.network_name)).filter(Boolean))],
    [selectedProducts],
  );
  const networkProducts = selectedProducts.filter((product: any) =>
    campaignNetworkKey(product.network_name) === campaignNetworkKey(form.networkName)
  );
  const selectedProductIds = form.plans.map((plan) => plan.productId).filter(Boolean);

  function defaultForm(providerId = providers.find((item: any) =>
    item.enabled && item.data_enabled && ["arewabundle", "bigisub"].includes(item.adapter)
  )?.id ?? ""): CampaignForm {
    const first = products.find((product: any) =>
      product.provider_id === providerId && product.active && !product.archived &&
      product.data_plan_id && product.data_size_mb
    );
    return {
      ...emptyForm(),
      providerId,
      networkName: first?.network_name ?? "",
      plans: [{ ...blankPlan(), productId: first?.id ?? "" }],
      startsAt: localDateTime(new Date().toISOString()),
      endsAt: defaultExpiry(),
    };
  }

  useEffect(() => {
    if (!query.data || initialized) return;
    setForm(defaultForm());
    setInitialized(true);
  }, [query.data, initialized]);

  function change<K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  function updatePlan(index: number, patch: Partial<CampaignPlanForm>) {
    setForm((current) => ({
      ...current,
      plans: current.plans.map((plan, i) => i === index ? { ...plan, ...patch } : plan),
    }));
  }
  function chooseCampaign(campaign: any) {
    const savedPlans = (campaign.plans ?? []).map((plan: any) => {
      const matchedProduct = products.find((product: any) =>
        product.id === plan.product_id ||
        (product.provider_id === campaign.provider_id &&
          product.network_name?.trim().toLowerCase() === campaign.network_name?.trim().toLowerCase() &&
          product.plan_name === plan.plan_name &&
          Number(product.data_size_mb) === Number(plan.plan_size_mb) &&
          product.active && !product.archived)
      );
      return {
        productId: matchedProduct?.id ?? "",
        promoPrice: String(Number(plan.promo_price_kobo) / 100),
        normalPrice: String(Number(plan.normal_price_kobo) / 100),
      };
    });
    setForm({
      id: campaign.id,
      isActive: campaign.is_active,
      providerId: campaign.provider_id,
      networkName: campaign.network_name,
      plans: savedPlans.length ? savedPlans.slice(0, 3) : [blankPlan()],
      totalSlots: String(campaign.total_slots),
      startsAt: localDateTime(campaign.starts_at),
      endsAt: localDateTime(campaign.ends_at),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function newCampaign() {
    setForm(defaultForm());
  }

  async function removeCampaign(campaign: any) {
    if (deletingId) return;
    if (!window.confirm("Delete this campaign? Its purchase and transaction history will be preserved.")) return;
    setDeletingId(campaign.id);
    try {
      await deleteCampaign({ data: { campaignId: campaign.id } });
      toast.success("Campaign deleted.");
      if (form.id === campaign.id) newCampaign();
      await queryClient.invalidateQueries({ queryKey: ["admin-data-campaigns"] });
      await queryClient.invalidateQueries({ queryKey: ["active-data-campaign"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete campaign.");
    } finally {
      setDeletingId(null);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (form.plans.length < 1 || form.plans.length > 3 ||
        form.plans.some((plan) => !plan.productId || !plan.promoPrice || !plan.normalPrice)) {
      toast.error("Choose a provider plan and enter both prices for every campaign plan.");
      return;
    }
    if (form.plans.some((plan) => Number(plan.normalPrice) < Number(plan.promoPrice) ||
        Number(plan.promoPrice) <= 0 || Number(plan.normalPrice) <= 0)) {
      toast.error("Each normal price must be greater than or equal to its campaign price.");
      return;
    }
    setBusy(true);
    try {
      await save({
        data: {
          id: form.id,
          isActive: form.isActive,
          providerId: form.providerId,
          networkName: form.networkName,
          plans: form.plans.map((plan) => ({
            productId: plan.productId,
            promoPriceKobo: Math.round(Number(plan.promoPrice) * 100),
            normalPriceKobo: Math.round(Number(plan.normalPrice) * 100),
          })),
          totalSlots: Number(form.totalSlots),
          startsAt: new Date(form.startsAt).toISOString(),
          endsAt: new Date(form.endsAt).toISOString(),
        },
      });
      toast.success(form.id ? "Data campaign updated." : "Data campaign created.");
      newCampaign();
      await queryClient.invalidateQueries({ queryKey: ["admin-data-campaigns"] });
      await queryClient.invalidateQueries({ queryKey: ["active-data-campaign"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save campaign.");
    } finally {
      setBusy(false);
    }
  }

  if (query.isLoading) return <div className="h-48 animate-pulse rounded-2xl bg-muted" />;
  if (query.error || !query.data) return <p className="rounded-xl border p-4 text-sm text-muted-foreground">Campaign administration is temporarily unavailable. Confirm that the campaign migration has been applied.</p>;

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-br from-emerald-700 via-green-700 to-teal-800 p-5 text-white">
        <div className="flex items-center gap-3"><Megaphone className="size-7" /><div><h2 className="text-xl font-bold">Data Flash Sale</h2><p className="text-sm text-white/80">Create limited-slot data offers for Smart Browsers customers.</p></div></div>
        <div className="mt-4 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-white/15 px-3 py-1">{query.data.campaigns.length} campaigns</span><span className="rounded-full bg-white/15 px-3 py-1">{query.data.purchases.length} recent purchases</span></div>
      </section>

      <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{form.id ? "Edit campaign" : "Create a campaign"}</h3><Button type="button" size="sm" variant="outline" onClick={newCampaign}><Plus className="mr-1 size-4" />New</Button></div>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={form.isActive} onChange={(event) => change("isActive", event.target.checked)} /> Campaign is active</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Delivery provider<select className="mt-1 h-10 w-full rounded-xl border bg-background px-3" value={form.providerId} onChange={(event) => {
            const providerId = event.target.value;
            const first = products.find((product: any) => product.provider_id === providerId && product.active && !product.archived && product.data_plan_id && product.data_size_mb);
            setForm((current) => ({
              ...current,
              providerId,
              networkName: first?.network_name ?? "",
              plans: [{ ...blankPlan(), productId: first?.id ?? "" }],
            }));
          }} required><option value="">Select provider</option>{providers.map((provider: any) => <option key={provider.id} value={provider.id}>{provider.name} · {provider.adapter}{provider.enabled && provider.data_enabled ? "" : " (disabled)"}</option>)}</select></label>
          <label className="text-sm">Campaign network<select className="mt-1 h-10 w-full rounded-xl border bg-background px-3" value={campaignNetworkKey(form.networkName)} onChange={(event) => {
            const first = selectedProducts.find((product: any) => campaignNetworkKey(product.network_name) === event.target.value);
            setForm((current) => ({
              ...current,
              networkName: first?.network_name ?? "",
              plans: [{ ...blankPlan(), productId: first?.id ?? "" }],
            }));
          }} required><option value="">Select network</option>{networkOptions.map((network: string) => <option key={network} value={network}>{network}</option>)}</select></label>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Campaign data plans ({form.plans.length}/3)</h4><Button type="button" size="sm" variant="outline" disabled={form.plans.length >= 3} onClick={() => change("plans", [...form.plans, blankPlan()])}><Plus className="mr-1 size-4" />Add plan</Button></div>
          {form.plans.map((plan, index) => {
            const selectedProduct = products.find((product: any) => product.id === plan.productId);
            const availableProducts = networkProducts.filter((product: any) =>
              product.id === plan.productId || !selectedProductIds.includes(product.id)
            );
            return (
              <div key={index} className="space-y-3 rounded-xl border bg-muted/30 p-3">
                <div className="flex items-center justify-between"><p className="text-sm font-semibold">Plan {index + 1}</p>{form.plans.length > 1 && <Button type="button" size="icon" variant="ghost" onClick={() => change("plans", form.plans.filter((_, i) => i !== index))} aria-label="Remove plan"><X className="size-4" /></Button>}</div>
                <label className="block text-sm">Exact provider data plan<select className="mt-1 h-10 w-full rounded-xl border bg-background px-3" value={plan.productId} onChange={(event) => updatePlan(index, { productId: event.target.value })} required><option value="">Select plan for {form.networkName || "network"}</option>{availableProducts.map((product: any) => <option key={product.id} value={product.id}>{product.plan_name} · {product.data_size_mb}MB</option>)}</select></label>
                {selectedProduct && <p className="text-xs text-muted-foreground">Provider plan: {selectedProduct.network_name} · {selectedProduct.plan_name} · {selectedProduct.data_size_mb}MB. Provider price: {naira(selectedProduct.selling_price_kobo ?? 0)}.</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm">Campaign price (₦)<Input type="number" min="0.01" step="0.01" value={plan.promoPrice} onChange={(event) => updatePlan(index, { promoPrice: event.target.value })} required /></label>
                  <label className="text-sm">Normal price (₦)<Input type="number" min="0.01" step="0.01" value={plan.normalPrice} onChange={(event) => updatePlan(index, { normalPrice: event.target.value })} required /></label>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Total shared campaign slots<Input type="number" min="1" max="100000" value={form.totalSlots} onChange={(event) => change("totalSlots", event.target.value)} required /></label>
          <label className="text-sm">Sale starts<div className="mt-1 flex items-center gap-2"><CalendarClock className="size-4 text-muted-foreground" /><Input type="datetime-local" value={form.startsAt} onChange={(event) => change("startsAt", event.target.value)} required /></div></label>
          <label className="text-sm">Sale ends<div className="mt-1 flex items-center gap-2"><CalendarClock className="size-4 text-muted-foreground" /><Input type="datetime-local" value={form.endsAt} onChange={(event) => change("endsAt", event.target.value)} required /></div></label>
        </div>
        <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">All plans in this campaign use {form.networkName || "one selected network"}. Customers choose one plan; every purchase uses exactly one slot from the shared total.</p>
        <Button type="submit" disabled={busy || !form.providerId || !form.networkName || form.plans.some((plan) => !plan.productId)} className="w-full sm:w-auto"><Save className="mr-2 size-4" />{busy ? "Saving…" : form.id ? "Save campaign changes" : "Create campaign"}</Button>
      </form>

      <section className="space-y-3">
        <h3 className="font-semibold">Campaigns</h3>
        {!query.data.campaigns.length && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">No campaigns yet. Create your first campaign above.</p>}
        {query.data.campaigns.map((campaign: any) => <article key={campaign.id} className="rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="flex items-center gap-2"><Tag className="size-4 shrink-0 text-primary" /><h4 className="font-semibold">{campaign.network_name} · {campaign.plans?.length ?? 1} plan(s)</h4></div>
            <div className="mt-2 space-y-1 text-sm text-muted-foreground">{(campaign.plans ?? []).map((plan: any) => <p key={plan.id}>{plan.plan_name} · {plan.plan_size_mb}MB · {naira(plan.promo_price_kobo)} promo / {naira(plan.normal_price_kobo)} normal</p>)}</div>
            <p className="mt-1 text-xs text-muted-foreground">{campaign.claimed_slots}/{campaign.total_slots} shared slots claimed</p><p className="mt-1 text-xs text-muted-foreground">Starts {new Date(campaign.starts_at).toLocaleString("en-NG")} · Ends {new Date(campaign.ends_at).toLocaleString("en-NG")}</p>
          </div><div className="flex items-center gap-2"><span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (campaign.is_active && new Date(campaign.ends_at).getTime() > Date.now() ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground")}>{campaign.is_active && new Date(campaign.ends_at).getTime() > Date.now() ? (new Date(campaign.starts_at).getTime() > Date.now() ? "Coming soon" : "Active") : "Inactive / ended"}</span><Button type="button" size="sm" variant="outline" onClick={() => chooseCampaign(campaign)}>Edit</Button><Button type="button" size="sm" variant="destructive" disabled={deletingId === campaign.id} onClick={() => removeCampaign(campaign)}><Trash2 className="mr-1 size-4" />{deletingId === campaign.id ? "Deleting…" : "Delete"}</Button></div></div>
        </article>)}
      </section>

      <section className="space-y-3">
        <h3 className="font-semibold">Recent campaign purchases</h3>
        {!query.data.purchases.length && <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">No purchases yet.</p>}
        {query.data.purchases.map((purchase: any) => <article key={purchase.id} className="rounded-xl border p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{purchase.phone}</strong><span className="font-semibold">{naira(purchase.amount_kobo)}</span></div><div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span>{purchase.network_name} · {purchase.status}</span><span>{new Date(purchase.created_at).toLocaleString("en-NG")}</span></div>{purchase.provider_reference && <p className="mt-1 break-all text-xs text-muted-foreground">Provider reference: {purchase.provider_reference}</p>}{purchase.provider_message && <p className="mt-1 text-xs text-muted-foreground">{purchase.provider_message}</p>}</article>)}
      </section>
    </div>
  );
}
