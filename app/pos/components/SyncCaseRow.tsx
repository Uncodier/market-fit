import { useRef, useState, useEffect } from "react";
import { Button } from "@/app/components/ui/button";
import { CardFooter } from "@/app/components/ui/card";
import { cn } from "@/lib/utils";
import type { PosOutboxRow } from "../local/types";
import { isReceivedCashReviewCandidate } from "../local/received-cash-review";
import { reconcilePosCheckout } from "../local/checkout-recovery";
import { needsSyncAttention } from "../local/reported-sync-failure";
import { syncCase } from "../sync-case";
import { reportSyncIssue, reportMessage } from "./report-sync-issue";
import { CancelCheckoutOperation, cancellationMessage } from "./CancelCheckoutOperation";
import { waitForSyncDialog } from "./sync-dialog-wait";
import { CheckoutReferences, paymentSummary } from "./PosCheckoutRecoveryDetails";

type Props = {
  row: PosOutboxRow;
  onReview?: (orderId: string | undefined, rowId: string) => void;
  refresh: (notice?: string) => void;
};

const names = { checkout: "Checkout", update_order_notes: "Order notes", create_lead: "New customer", check_in: "Check-in" };

export function SyncCaseRow({ row, onReview, refresh }: Props) {
  const info = syncCase(row);
  const { checkout, reviewOrderId, canCancel, canReport, canCheck, reported, cleared } = info;
  const [busy, setBusy] = useState<"check" | "report" | null>(null);
  const [error, setError] = useState<string>();
  const [cancelNotice, setCancelNotice] = useState<string>();
  const [editing, setEditing] = useState(false);
  const flight = useRef({ active: true, busy: false });
  useEffect(() => {
    const session = { active: true, busy: false };
    flight.current = session;
    return () => { session.active = false; };
  }, []);
  const reviewCash = !!onReview && isReceivedCashReviewCandidate(row);
  const confirming = editing && canCancel && !reviewCash;
  const showReview = !!onReview && !!(checkout || reviewOrderId);
  const hasActions = showReview || canCheck || canReport || canCancel;
  const { total, methods } = paymentSummary(row);
  const reference = row.resultOrderNumber || (reviewOrderId || row.clientMutationId).slice(-8);
  async function run(action: "report" | "check") {
    const session = flight.current;
    if (!session.active || session.busy || (action === "report" ? !canReport : !canCheck)) return;
    session.busy = true;
    setBusy(action);
    setCancelNotice(undefined);
    setError(undefined);
    try {
      if (action === "report") {
        const outcome = await reportSyncIssue(row.siteId, row.id);
        if (session.active) refresh(reportMessage(outcome));
      } else {
        const result = await waitForSyncDialog(reconcilePosCheckout(row.siteId, row.id), "The operation is still unconfirmed. Check again later.");
        if (session.active) refresh(result.state === "completed" ? "Checkout restored from the server." :
          result.state === "rejected" ? "Attempt closed without payment. Review it under All." : undefined);
      }
    } catch (failure) {
      if (!session.active) return;
      const message = failure instanceof Error ? failure.message : "Try again.";
      setError(action === "report" ? message : `Unable to check payment status. Try again. ${message}`);
    } finally {
      session.busy = false;
      if (session.active) setBusy(null);
    }
  }

  const failed = row.status === "failed";
  return <article className={cn("min-w-0 rounded-xl border bg-card text-sm text-card-foreground",
    !failed && "space-y-2 p-3 sm:p-4")}>
    <div className={cn("space-y-2", failed && "p-3 sm:p-4")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{row.payload.kind === "create_lead" ? row.payload.data.name : names[row.kind]}
            {" "}<span className="font-mono text-xs font-normal text-muted-foreground">#{reference}</span></h3>
          <div className="mt-0.5 text-xs text-muted-foreground">
            <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</time>
            {checkout && <> · {checkout.lines?.length ?? 0} items{methods && <> · {methods} · <strong className="tabular-nums text-foreground">{total}</strong></>}</>}
          </div>
        </div>
        <span className={cn("rounded-full px-2 py-1 text-xs font-medium", needsSyncAttention(row)
          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{info.label}</span>
      </div>
      {row.status !== "synced" && <p className="text-sm">{info.description}</p>}
      {reported ? <p className="text-xs text-muted-foreground">Reported to support</p> : cleared && <p className="text-xs text-muted-foreground">Alert cleared · Email not confirmed</p>}
      {row.inventoryReviewRequired && <p role="alert">Inventory history requires reconciliation by a manager.</p>}
      {error && !reported && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!confirming && <CheckoutReferences row={row} />}
    </div>
    {hasActions && <CardFooter role="group" aria-label={`Actions for #${reference}`} className={cn(
      "flex-wrap gap-1.5 p-0 [&_button]:whitespace-normal",
      failed && "rounded-b-xl border-t bg-muted/30 px-3 py-2.5 sm:px-4",
    )}>
      {cancelNotice && canCancel && <p role="alert" className="w-full rounded-md bg-amber-500/10 p-2 text-sm">{cancelNotice}</p>}
      {!confirming && <>
        {showReview && onReview && <Button type="button" size="sm" variant={needsSyncAttention(row) ? "default" : "outline"}
          onClick={() => onReview(reviewOrderId, row.id)}>{reviewCash ? "Review received cash" : "Review order"}</Button>}
        {canCheck && <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => void run("check")}>
          {busy === "check" ? "Checking payment status…" : "Check payment status"}</Button>}
        {canReport && <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => void run("report")}>
          {busy === "report" ? "Sending to support…" : cleared ? "Retry support email" : "Report to support & dismiss alert"}</Button>}
      </>}
      {canCancel && !reviewCash && <CancelCheckoutOperation siteId={row.siteId} rowId={row.id} disabled={!!busy}
        hasPayment={!!checkout?.payments?.length || !!checkout?.paymentMethod}
        onEditing={value => { setEditing(value); setError(undefined); setCancelNotice(undefined); }}
        onResolved={outcome => {
          const message = cancellationMessage(outcome);
          if (outcome.state !== "rejected" && outcome.state !== "completed") setCancelNotice(message);
          refresh(`#${reference} · ${message}`);
        }} />}
    </CardFooter>}
  </article>;
}