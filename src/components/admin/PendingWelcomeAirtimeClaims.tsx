import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getPendingWelcomeAirtimeClaims,
  requeryWelcomeAirtimeClaim,
  resolveArewabundleWelcomeClaim,
} from "@/lib/welcome-airtime.functions";

type Claim = {
  id: string;
  user_id: string;
  phone: string;
  network_name: string;
  amount_kobo: number;
  status: string;
  provider_adapter: "arewabundle" | "bigisub" | null;
  provider_reference: string | null;
  provider_message: string | null;
  created_at: string;
  last_checked_at: string | null;
};

export function PendingWelcomeAirtimeClaims() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "pending-welcome-airtime"],
    queryFn: () => getPendingWelcomeAirtimeClaims(),
    refetchInterval: 30_000,
  });
  const requery = useServerFn(requeryWelcomeAirtimeClaim);
  const [busyId, setBusyId] = useState<string | null>(null);
  const rows = (query.data ?? []) as Claim[];

  async function checkBigisub(claimId: string) {
    setBusyId(claimId);
    try {
      const result = await requery({ data: { claimId } });
      toast.success(result.message);
      await queryClient.invalidateQueries({ queryKey: ["admin", "pending-welcome-airtime"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not check this provider transaction.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-soft">
      <header>
        <h2 className="font-display text-lg font-semibold">Welcome Airtime Claims Needing Review</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Unconfirmed gifts keep their slot reserved. Never resend airtime while a claim is pending or uncertain.
        </p>
      </header>
      {query.isLoading && <p className="text-sm text-muted-foreground">Loading welcome gift review queue…</p>}
      {query.isError && <p className="text-sm text-destructive">Could not load welcome gift claims.</p>}
      {!query.isLoading && !query.isError && rows.length === 0 && (
        <p className="rounded-xl bg-muted p-3 text-sm">No unresolved welcome airtime claims.</p>
      )}
      <div className="space-y-2">
        {rows.map((row) => (
          <article key={row.id} className="space-y-2 rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{row.network_name} · ₦{(Number(row.amount_kobo) / 100).toLocaleString("en-NG")}</strong>
              <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{row.status}</span>
            </div>
            <p className="text-sm">Recipient: {row.phone}</p>
            <p className="text-xs text-muted-foreground">Provider: {row.provider_adapter ?? "Not selected"} · Customer ID: {row.user_id}</p>
            {row.provider_reference && <p className="break-all text-xs text-muted-foreground">Provider reference: {row.provider_reference}</p>}
            {row.provider_message && <p className="break-words text-xs text-muted-foreground">{row.provider_message}</p>}
            <p className="text-xs text-muted-foreground">Created: {new Date(row.created_at).toLocaleString("en-NG")}</p>
            {row.provider_adapter === "bigisub" && (
              <Button type="button" size="sm" variant="outline" disabled={busyId === row.id || !row.provider_reference} onClick={() => void checkBigisub(row.id)}>
                {busyId === row.id ? <Loader2 className="mr-2 size-4 animate-spin" /> : <RefreshCw className="mr-2 size-4" />}
                Recheck Bigisub status
              </Button>
            )}
            {row.provider_adapter === "arewabundle" && (
              <ArewabundleClaimReview
                row={row}
                onResolved={() => queryClient.invalidateQueries({ queryKey: ["admin", "pending-welcome-airtime"] })}
              />
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function ArewabundleClaimReview({ row, onResolved }: { row: Claim; onResolved: () => void }) {
  const resolve = useServerFn(resolveArewabundleWelcomeClaim);
  const [finalStatus, setFinalStatus] = useState<"successful" | "failed">("successful");
  const [providerReference, setProviderReference] = useState("");
  const [confirmationNote, setConfirmationNote] = useState("");
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!verified || confirmationNote.trim().length < 10 || busy) return;
    setBusy(true);
    try {
      const result = await resolve({
        data: {
          claimId: row.id,
          finalStatus,
          providerReference: providerReference.trim() || undefined,
          confirmationNote: confirmationNote.trim(),
          verifiedInProviderHistory: true,
        },
      });
      toast.success(result.message);
      onResolved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not resolve this claim.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
      <p className="text-xs font-semibold">Check this exact recipient and ₦100 amount in Arewabundle transaction history first.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <select value={finalStatus} onChange={(event) => setFinalStatus(event.target.value as "successful" | "failed")} className="rounded-lg border bg-background px-2 py-2 text-sm">
          <option value="successful">Provider confirms successful</option>
          <option value="failed">Provider confirms failed</option>
        </select>
        <input value={providerReference} onChange={(event) => setProviderReference(event.target.value)} placeholder="Provider reference (optional)" className="min-w-0 rounded-lg border bg-background px-2 py-2 text-sm" />
      </div>
      <textarea value={confirmationNote} onChange={(event) => setConfirmationNote(event.target.value)} placeholder="Record what you verified in provider history (at least 10 characters)" rows={2} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" required minLength={10} maxLength={400} />
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} className="mt-0.5" />
        <span>I verified the provider's transaction history for this exact phone number and ₦100 request.</span>
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy || !verified || confirmationNote.trim().length < 10}>
        {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
        Record verified outcome
      </Button>
    </form>
  );
}
