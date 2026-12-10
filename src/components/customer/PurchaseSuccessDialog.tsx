import { CheckCircle2, Copy, X } from "lucide-react";
import { toast } from "sonner";

export type PurchaseReceipt = {
  service: "data" | "airtime";
  network: string;
  item: string;
  phone: string;
  amountNaira: number;
  reference: string;
  completedAt: string;
};

export function PurchaseSuccessDialog({ receipt, onClose }: { receipt: PurchaseReceipt | null; onClose: () => void }) {
  if (!receipt) return null;
  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(receipt.reference);
      toast.success("Transaction reference copied.");
    } catch {
      toast.error("Could not copy the reference. You can select it manually.");
    }
  };
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="purchase-success-title" className="w-full max-w-md overflow-hidden rounded-3xl border bg-card shadow-2xl">
        <div className="bg-emerald-600 px-5 pb-6 pt-7 text-center text-white">
          <button type="button" onClick={onClose} aria-label="Close receipt" className="ml-auto grid size-8 place-items-center rounded-full bg-white/15"><X className="size-4" /></button>
          <CheckCircle2 className="mx-auto mt-1 size-14" />
          <h2 id="purchase-success-title" className="mt-3 text-xl font-bold">{receipt.service === "data" ? "Data Purchase Successful!" : "Airtime Purchase Successful!"}</h2>
          <p className="mt-1 text-sm text-white/85">{receipt.service === "data" ? "Your data delivery has been confirmed." : "Your airtime recharge has been confirmed."}</p>
          <p className="mt-4 text-3xl font-extrabold">{receipt.service === "data" ? receipt.item : `₦${receipt.amountNaira.toLocaleString("en-NG")}`}</p>
          {receipt.service === "data" && <p className="mt-1 text-sm text-white/85">{receipt.network} data bundle</p>}
        </div>
        <div className="space-y-3 p-5">
          <div className="divide-y rounded-2xl border px-3">
            <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Network</span><strong>{receipt.network}</strong></div>
            {receipt.service === "airtime" && <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Service</span><strong>Airtime recharge</strong></div>}
            <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Phone number</span><strong>{receipt.phone}</strong></div>
            {receipt.service === "data" && <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Data plan</span><strong className="text-right">{receipt.item}</strong></div>}
            <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Amount paid</span><strong>₦{receipt.amountNaira.toLocaleString("en-NG")}</strong></div>
            <div className="flex justify-between gap-3 py-3 text-sm"><span className="text-muted-foreground">Status</span><strong className="text-emerald-600">Successful</strong></div>
            <div className="py-3 text-sm"><span className="text-muted-foreground">Transaction reference</span><button type="button" onClick={copyReference} className="mt-1 flex w-full items-center justify-between gap-2 break-all text-left font-mono text-xs"><span>{receipt.reference}</span><Copy className="size-4 shrink-0" /></button></div>
            <div className="flex justify-between gap-3 py-3 text-xs"><span className="text-muted-foreground">Date</span><span className="text-right">{new Date(receipt.completedAt).toLocaleString("en-NG")}</span></div>
          </div>
          <p className="rounded-xl bg-muted p-3 text-center text-sm text-muted-foreground">{receipt.service === "data" ? `Your ${receipt.item} bundle was successfully delivered to ${receipt.phone}. Thank you for choosing Smart Browsers!` : `₦${receipt.amountNaira.toLocaleString("en-NG")} airtime was successfully sent to ${receipt.phone}. Thank you for choosing Smart Browsers!`}</p>
          <button type="button" onClick={onClose} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground">Done</button>
        </div>
      </section>
    </div>
  );
}
