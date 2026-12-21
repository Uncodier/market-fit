import { useId, useRef, useState, useEffect } from "react";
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
  refresh: (notice?: string, temporary?: boolean) => void;
  label: (key: string, fallback: string) => string;
};

const names = { checkout: "Checkout", update_order_notes: "Order notes", create_lead: "New customer", check_in: "Check-in" };

export function SyncCaseRow({ row, onReview, refresh, label }: Props) {
  const [more, setMore] = useState(false);
  const actionsId = useId();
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
        if (session.active) refresh(label(`pos.queue.report.${outcome}`, reportMessage(outcome)), outcome === "reported");
      } else {
        const result = await waitForSyncDialog(reconcilePosCheckout(row.siteId, row.id), "The operation is still unconfirmed. Check again later.");
        if (session.active) refresh(result.state === "completed" ? label("pos.queue.restored", "Checkout restored from the server.") :
          result.state === "rejected" ? label("pos.queue.closed", "Attempt closed without payment. Review it in History.") : undefined);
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

  return <article className="min-w-0 space-y-3 py-4 text-sm">
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{row.payload.kind === "create_lead" ? row.payload.data.name : label(`pos.queue.${row.kind}`, names[row.kind])}
            {" "}<span className="font-mono text-xs font-normal text-muted-foreground">#{reference}</span></h3>
          <div className="mt-0.5 text-xs text-muted-foreground">
            <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</time>
            {checkout && <> · {checkout.lines?.length ?? 0} {label("pos.queue.items", "items")}{methods && <> · {methods} · <strong className="tabular-nums text-foreground">{total}</strong></>}</>}
          </div>
        </div>
        <span className={cn("rounded-full px-2 py-1 text-xs font-medium", needsSyncAttention(row)
          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{label(`pos.queue.state.${info.state}`, info.label)}</span>
      </div>
      {row.status !== "synced" && <p className="leading-relaxed">{label(`pos.queue.description.${info.state === "closed" && row.orderCancelled ? "cancelled" : info.state}`, info.description)}</p>}
      {reported ? <p className="text-xs text-muted-foreground">{label("pos.queue.reported", "Reported to support")}</p> : cleared && <p className="text-xs text-muted-foreground">{label("pos.queue.unconfirmed", "Alert cleared · Email not confirmed")}</p>}
      {row.inventoryReviewRequired && <p role="alert">Inventory history requires reconciliation by a manager.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
    <CardFooter role="group" aria-label={`Actions for #${reference}`} className="flex-wrap gap-2 p-0 [&_button]:whitespace-normal">
      {cancelNotice && canCancel && <p role="alert" className="w-full rounded-md bg-amber-500/10 p-2 text-sm">{cancelNotice}</p>}
      {!confirming && <>
        {canCheck && <Button type="button" size="sm" variant={needsSyncAttention(row) && !reviewCash ? "default" : "outline"} disabled={!!busy} onClick={() => void run("check")}>
          {busy === "check" ? label("pos.queue.checking", "Checking payment status…") : label("pos.queue.check", "Check payment status")}</Button>}
        {showReview && onReview && <Button type="button" size="sm" variant={reviewCash ? "default" : "outline"}
          onClick={() => onReview(reviewOrderId, row.id)}>{reviewCash ? label("pos.queue.cash", "Review received cash") : label("pos.queue.review", "Review order")}</Button>}
        <Button type="button" size="sm" variant="ghost" className="ml-auto tracking-widest" aria-label={label("pos.queue.more", "More actions")}
          aria-expanded={more} aria-controls={actionsId} onClick={() => setMore(value => !value)}>•••</Button>
      </>}
      <div id={actionsId} hidden={!more} className="w-full min-w-0 space-y-2 rounded-lg bg-muted/40 p-3">
        {!confirming && <>
        {canReport && <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => void run("report")}>
          {busy === "report" ? label("pos.queue.sending", "Sending to support…") : cleared ? label("pos.queue.retryEmail", "Retry support email") : label("pos.queue.report", "Report to support & dismiss alert")}</Button>}
        <CheckoutReferences row={row} title={label("pos.queue.details", "Technical details")} />
        </>}
      {canCancel && !reviewCash && <CancelCheckoutOperation siteId={row.siteId} rowId={row.id} disabled={!!busy} label={label}
        hasPayment={!!checkout?.payments?.length || !!checkout?.paymentMethod}
        onEditing={value => { setEditing(value); setError(undefined); setCancelNotice(undefined); }}
        onResolved={outcome => {
          const message = cancellationMessage(outcome, label);
          if (outcome.state !== "rejected" && outcome.state !== "completed") setCancelNotice(message);
          if (outcome.state === "rejected") setMore(false);
          refresh(`#${reference} · ${message}`, outcome.state === "rejected");
        }} />}
      </div>
    </CardFooter>
  </article>;
}