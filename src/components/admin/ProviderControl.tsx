import { useState } from "react";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, RefreshCw, Pencil, Trash2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatNaira, nairaToKobo } from "@/lib/wallet";
import { addProvider, archiveProduct, deleteProvider, getProviderControl, saveProduct, saveProviderCredentials, setProviderServiceAvailability, testProviderConnection } from "@/lib/vtu.functions";
import type { z } from "zod";
import { productSchema } from "@/lib/vtu-schemas";
import type { Tables } from "@/integrations/supabase/types";

export const providerControlQuery = queryOptions({ queryKey: ["admin", "vtu-control"], queryFn: () => getProviderControl(), staleTime: 30000, refetchInterval: 60000 });

export function ProviderControl() {
  const { data } = useSuspenseQuery(providerControlQuery);
  const qc = useQueryClient();
  const add = useServerFn(addProvider);
  const save = useServerFn(saveProduct);
  const remove = useServerFn(archiveProduct);
  const test = useServerFn(testProviderConnection);
  const saveCredentials = useServerFn(saveProviderCredentials);
  const deleteProviderFn = useServerFn(deleteProvider);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [adapter, setAdapter] = useState<"arewabundle" | "bigisub" | "unimplemented">("arewabundle");
  const [editing, setEditing] = useState<{ provider: string; service: "data" | "airtime"; product?: Tables<"vtu_products"> } | null>(null);
  const [notice, setNotice] = useState("");
  const [credentialInputs, setCredentialInputs] = useState<Record<string, { apiToken: string; transactionPin: string }>>({});
  async function run(action: () => Promise<unknown>) {
      setBusy(true);
        try {
            await action();
                await qc.invalidateQueries({ queryKey: providerControlQuery.queryKey });
                  } catch (error) {
                      const message = error instanceof Error
                            ? error.message
                                  : "Could not complete the action. Please try again.";

                                      setNotice(`Connection or settings check failed: ${message}`);
                                          toast.error(message);
                                            } finally {
                                                setBusy(false);
                                                  }
                                                }
  return <div className="space-y-6">
    <div className="flex items-start gap-3 border-l-4 border-gold bg-muted p-4 text-sm">
      <ShieldAlert className="size-5 shrink-0 text-primary" />
      <p>Connection check verifies provider credentials. Bigisub has no sandbox; its live airtime API can spend provider funds, so only test with adult oversight and a small amount.</p>
    </div>
    <div className="flex justify-end"><Button variant="outline" onClick={() => setAdding(!adding)}><Plus />Add provider</Button></div>
    {adding && <form className="grid gap-3 border-b pb-5 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await add({ data: { name, adapter } }); setAdding(false); setName(""); }); }}>
      <label className="text-sm">Provider name<Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="text-sm">Connection<select className="mt-1 h-9 w-full rounded-md border bg-background px-3" value={adapter} onChange={(e) => setAdapter(e.target.value as "arewabundle" | "bigisub" | "unimplemented")}><option value="arewabundle">Arewabundle</option><option value="bigisub">Bigisub</option><option value="unimplemented">Future provider — not connected</option></select></label>
      <Button className="self-end" disabled={busy}><Plus />Save provider</Button>
    </form>}
    {!data.providers.length && <p className="text-sm text-muted-foreground">No provider settings saved. Add a provider to configure its plans.</p>}
    {data.providers.map((p) => <section key={p.id} className="space-y-4 border-b pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">{p.name}</h2><Button variant="outline" disabled={busy || p.adapter === "unimplemented"} onClick={() => void run(async () => { const result = await test({ data: { id: p.id } }); setNotice(result.message); })}><RefreshCw />Test connection</Button></div>
      <ProviderAvailability provider={p} busy={busy} onSave={(values) => void run(async () => { await setProviderServiceAvailability({ data: { id: p.id, ...values } }); toast.success("Provider service availability saved"); })} />
      {p.adapter === "bigisub" && <div className="rounded-xl border p-4 space-y-3">
        <h3 className="font-semibold">Bigisub secure credentials</h3>
        <p className="text-xs text-muted-foreground">Saved values are encrypted. Leave a field blank to keep its current value. Enter new values only when setting or replacing credentials.</p>
        <label className="block text-sm">API token<Input type="password" autoComplete="off" value={credentialInputs[p.id]?.apiToken ?? ""} onChange={(e) => setCredentialInputs((prev) => ({ ...prev, [p.id]: { apiToken: e.target.value, transactionPin: prev[p.id]?.transactionPin ?? "" } }))} placeholder="Paste API token here" /></label>
        <label className="block text-sm">Transaction PIN<Input type="password" autoComplete="off" inputMode="numeric" value={credentialInputs[p.id]?.transactionPin ?? ""} onChange={(e) => setCredentialInputs((prev) => ({ ...prev, [p.id]: { apiToken: prev[p.id]?.apiToken ?? "", transactionPin: e.target.value } }))} placeholder="Enter transaction PIN" /></label>
        <Button disabled={busy || (!credentialInputs[p.id]?.apiToken && !credentialInputs[p.id]?.transactionPin)} onClick={() => void run(async () => { const values = credentialInputs[p.id]; await saveCredentials({ data: { id: p.id, ...(values?.apiToken ? { apiToken: values.apiToken } : {}), ...(values?.transactionPin ? { transactionPin: values.transactionPin } : {}) } }); setCredentialInputs((prev) => ({ ...prev, [p.id]: { apiToken: "", transactionPin: "" } })); toast.success("Credentials saved encrypted. Test connection next."); })}>Save credentials</Button>
      </div>}
      <div className="flex justify-end"><Button variant="destructive" disabled={busy} onClick={() => { if (window.confirm("Delete provider " + p.name + " and ALL its plan/network mappings? This cannot be undone.")) void run(async () => { await deleteProviderFn({ data: { id: p.id } }); toast.success("Provider deleted"); }); }}><Trash2 />Delete provider</Button></div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4"><div><dt className="text-muted-foreground">Account connection</dt><dd className="font-semibold">{p.connection_status === "authenticated" ? "Connected" : p.connection_status.replaceAll("_", " ")}</dd></div><div><dt className="text-muted-foreground">Provider wallet balance</dt><dd className="font-semibold">{p.balance_naira !== null ? formatNaira(Math.round(p.balance_naira * 100)) : "Unavailable"}</dd>{p.balance_checked_at && <dd className="text-xs text-muted-foreground">Checked {new Date(p.balance_checked_at).toLocaleTimeString("en-NG")}</dd>}</div><div><dt className="text-muted-foreground">Last authentication</dt><dd>{p.last_authenticated_at ? new Date(p.last_authenticated_at).toLocaleString("en-NG") : "Not tested"}</dd></div><div><dt className="text-muted-foreground">Customer services</dt><dd>{p.adapter === "arewabundle" ? "Subject to purchase safety checks" : p.data_enabled && p.airtime_enabled ? "Data and airtime enabled" : p.data_enabled ? "Data enabled" : p.airtime_enabled ? "Airtime enabled" : "Purchases disabled"}</dd></div></dl>
      {p.last_error && <p role="alert" className="text-sm text-destructive">{p.last_error}</p>}
      {(["data", "airtime"] as const).map((service) => <div key={service} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{service === "data" ? "Data Plan Management" : "Airtime Network Management"}</h3><Button size="sm" variant="outline" onClick={() => setEditing({ provider: p.id, service })}><Plus />{service === "data" ? "Add plan" : "Add network"}</Button></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[550px] text-left text-sm"><thead className="bg-muted text-muted-foreground"><tr>{["Network", "Plan / network", "Price", "Availability", "Actions"].map((h) => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead><tbody>
          {data.products.filter((x) => x.provider_id === p.id && x.service === service).map((x) => <tr key={x.id} className="border-b"><td className="p-2">{x.network_name}</td><td className="p-2">{x.plan_name}<span className="block text-xs text-muted-foreground">{x.validity}</span></td><td className="p-2">{service === "data" ? formatNaira(x.selling_price_kobo ?? 0) : `Face value + ${x.markup_percent}%`}</td><td className="p-2">{x.active ? "Configured active · gated" : "Inactive"}</td><td className="flex gap-1 p-2"><Button size="icon" variant="ghost" aria-label={`Edit ${x.plan_name}`} onClick={() => setEditing({ provider: p.id, service, product: x })}><Pencil /></Button><Button size="icon" variant="ghost" aria-label={`Remove ${x.plan_name}`} disabled={busy} onClick={() => { if (window.confirm(`Remove ${x.plan_name}?`)) void run(() => remove({ data: { id: x.id } })); }}><Trash2 /></Button></td></tr>)}
        </tbody></table></div>
      </div>)}
    </section>)}
    {notice && <p role="status" className="border-l-4 border-primary p-3 text-sm">{notice}</p>}
    {editing && <MappingForm key={editing.product?.id ?? `${editing.provider}-${editing.service}`}  {...editing} adapter={data.providers.find((p) => p.id === editing.provider)?.adapter ?? "unimplemented"} busy={busy} onCancel={() => setEditing(null)} onSave={(values) => void run(async () => { await save({ data: values }); setEditing(null); toast.success("Mapping saved"); })} />}
    <div className="text-sm text-muted-foreground">Plan validation is not documented by Arewabundle. A saved mapping is not a successful purchase test.</div>
    <section><h3 className="mb-2 font-semibold">Configuration activity</h3><ul className="space-y-2 text-xs text-muted-foreground">{data.audit.map((a) => <li key={a.id}>{new Date(a.created_at).toLocaleString("en-NG")} · {a.action} · {a.entity_type === "vtu_products" ? "Product mapping" : "Provider settings"}</li>)}</ul></section>
  </div>;
}

type ProviderAvailabilityProps = {
  provider: { id: string; adapter: string; enabled: boolean; data_enabled: boolean; airtime_enabled: boolean };
  busy: boolean;
  onSave: (values: { enabled: boolean; dataEnabled: boolean; airtimeEnabled: boolean }) => void;
};
function ProviderAvailability({ provider, busy, onSave }: ProviderAvailabilityProps) {
  const [enabled, setEnabled] = useState(provider.enabled);
  const [dataEnabled, setDataEnabled] = useState(provider.data_enabled);
  const [airtimeEnabled, setAirtimeEnabled] = useState(provider.airtime_enabled);
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); onSave({ enabled, dataEnabled, airtimeEnabled }); }}>
    <h3 className="font-semibold">Customer purchase activation</h3>
    <p className="text-xs text-muted-foreground">A saved plan is not shown to customers until its provider and matching service are enabled. Connection testing does not automatically enable purchases.</p>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enable provider</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dataEnabled} disabled={!enabled || provider.adapter === "unimplemented"} onChange={(e) => setDataEnabled(e.target.checked)} /> Enable data purchases</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={airtimeEnabled} disabled={!enabled || provider.adapter === "unimplemented"} onChange={(e) => setAirtimeEnabled(e.target.checked)} /> Enable airtime purchases</label>
    <Button type="submit" size="sm" disabled={busy}>Save availability</Button>
  </form>;
}

const DATA_PLAN_CATEGORIES = ["SME", "Data transfer", "Awoof", "Corporate gifting", "Gifting"] as const;
function inferDataSizeMb(planName: string): number | null {
  const match = planName.match(/(?:^|[^\d])(\d+(?:\.\d+)?)\s*(GB|MB)\b/i);
  if (!match) return null;
  const quantity = Number(match[1]);
  const mb = Math.round(quantity * (match[2]?.toUpperCase() === "GB" ? 1024 : 1));
  return Number.isSafeInteger(mb) && mb > 0 && mb <= 1_000_000 ? mb : null;
}
type SaveInput = z.input<typeof productSchema>;
function MappingForm({ provider, service, product, adapter, busy, onCancel, onSave }: { provider: string; service: "data" | "airtime"; product?: Tables<"vtu_products">; adapter: string; busy: boolean; onCancel: () => void; onSave: (value: SaveInput) => void }) {
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (key: string) => String(f.get(key) ?? "").trim();
    const money = (key: string) => { const value = text(key); if (!value) return null; const kobo = nairaToKobo(value); if (kobo === null) throw new Error("Enter valid amounts between ₦0.01 and ₦100,000."); return kobo; };
    try { onSave({ id: product?.id, provider_id: provider, service, network_name: text("network_name"), network_id: Number(text("network_id")), plan_name: text("plan_name"), data_plan_id: service === "data" ? Number(text("data_plan_id")) : null, data_size_mb: service === "data" ? inferDataSizeMb(text("plan_name")) : null, plan_type: service === "data" ? text("plan_type") : null, validity: text("validity") || null, cost_kobo: money("cost"), selling_price_kobo: service === "data" ? money("price") : null, min_amount_kobo: money("min"), max_amount_kobo: money("max"), markup_percent: Number(text("markup")), active: f.get("active") === "on" }); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Invalid mapping."); }
  }
  const airtimeNetworkOptions = [
    { name: "MTN", id: 1 }, { name: "Glo", id: 2 }, { name: "Airtel", id: 3 }, { name: "9mobile", id: 4 },
  ];
  const selectedAirtimeNetwork = airtimeNetworkOptions.find((n) =>
    n.name.toLowerCase() === (product?.network_name ?? "").trim().toLowerCase()
  );
  type MappingField = { key: string; label: string; value: string | number | null; required?: boolean; select?: boolean; numeric?: boolean; readOnly?: boolean; bigisubNetwork?: boolean; category?: boolean };
  const fields: MappingField[] = [
    ...(service === "airtime" ? [
      { key: "network_name", label: "Network", value: selectedAirtimeNetwork?.name ?? product?.network_name ?? null, required: true, select: true },
      { key: "network_id", label: "Network ID (automatically assigned)", value: selectedAirtimeNetwork?.id ?? product?.network_id ?? null, required: true, numeric: true, readOnly: true },
    ] : adapter === "bigisub" ? [
      { key: "network_name", label: "Network", value: product?.network_name ?? null, required: true, select: true, bigisubNetwork: true },
      { key: "network_id", label: "Bigisub network ID (automatic)", value: product?.network_id ?? null, required: true, numeric: true, readOnly: true },
    ] : [
      { key: "network_name", label: "Network name", value: product?.network_name ?? null, required: true },
      { key: "network_id", label: "Provider network ID", value: product?.network_id ?? null, required: true, numeric: true },
    ]),
    { key: "plan_name", label: service === "data" ? "Customer plan name" : "Network display name", value: (service === "airtime" ? (selectedAirtimeNetwork?.name ?? product?.plan_name) : product?.plan_name) ?? null, required: true },
    ...(service === "data" ? [
      { key: "data_plan_id", label: "Provider data_plan ID", value: product?.data_plan_id ?? null, required: true, numeric: true },
      { key: "plan_type", label: "Plan category", value: product?.plan_type ?? null, required: true, select: true, category: true },
      { key: "validity", label: "Validity period", value: product?.validity ?? null },
      { key: "price", label: "Customer selling price (₦)", value: product?.selling_price_kobo ? product.selling_price_kobo / 100 : "", required: true },
      { key: "cost", label: "Confirmed provider cost (₦, optional)", value: product?.cost_kobo ? product.cost_kobo / 100 : "" },
    ] : [
      { key: "min", label: "Provider-confirmed minimum (₦, optional)", value: product?.min_amount_kobo ? product.min_amount_kobo / 100 : "" },
      { key: "max", label: "Provider-confirmed maximum (₦, optional)", value: product?.max_amount_kobo ? product.max_amount_kobo / 100 : "" },
      { key: "markup", label: "Customer markup (%)", value: product?.markup_percent ?? 0 },
    ]),
  ];
  return <form onSubmit={submit} className="space-y-4 border-t pt-5"><h3 className="font-semibold">{product ? "Edit" : "Add"} {service === "data" ? "data plan" : "airtime network"}</h3><div className="grid gap-3 sm:grid-cols-2">{fields.map((f) => <label key={f.key} className="text-sm">{f.label}{f.select ? <select name={f.key} defaultValue={f.value ?? ""} required={f.required} className="mt-1 h-9 w-full rounded-md border bg-background px-3" onChange={(e) => { if (f.category) return; const idInput = e.currentTarget.form?.elements.namedItem("network_id") as HTMLInputElement | null; const choices = f.bigisubNetwork ? [{name:"MTN",id:1},{name:"Glo",id:2},{name:"Airtel",id:3},{name:"9mobile",id:4}] : airtimeNetworkOptions; if (idInput) idInput.value = String(choices.find((n) => n.name === e.target.value)?.id ?? ""); if (service === "airtime") { const planInput = e.currentTarget.form?.elements.namedItem("plan_name") as HTMLInputElement | null; if (planInput) planInput.value = e.target.value; } }}><option value="">{f.category ? "Select category" : "Select network"}</option>{(f.category ? ["SME","Data transfer","Awoof","Corporate gifting","Gifting"].map((name) => ({name})) : f.bigisubNetwork ? [{name:"MTN",id:1},{name:"Glo",id:2},{name:"Airtel",id:3},{name:"9mobile",id:4}] : airtimeNetworkOptions).map((n) => <option key={n.name} value={n.name}>{n.name}</option>)}</select> : <Input name={f.key} defaultValue={f.value ?? ""} required={f.required} type={f.numeric ? "number" : "text"} min={f.numeric ? 1 : undefined} maxLength={100} readOnly={f.readOnly} />}</label>)}</div><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={product?.active ?? false} />Mapping active (purchases remain gated)</label><div className="flex gap-2"><Button disabled={busy}>Save mapping</Button><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button></div></form>;
}