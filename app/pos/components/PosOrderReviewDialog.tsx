"use client";

import { useEffect, useRef, useState } from "react";
import { isPosOrderPaid, posOrderAmountDue } from "../open-orders";
import { confirmedRejectedPayment, paymentConsentKey, replacementCandidate, type ReplacementPayment } from "../replacement-payment";
import { posOrderVersion } from "../order-version";
import { readReview, type ReviewSnapshot } from "../local/read-queued-order-review";
import { reconcilePosCheckout } from "../local/checkout-recovery";
import { isActiveSyncFailure, isReportedSyncFailure } from "../local/reported-sync-failure";
import { requestPosAccessRecheck } from "../local/access-recheck";
import { canReviewReceivedCash, recoverReceivedCash } from "../local/recover-received-cash";
import { PosCheckoutRecoveryDetails } from "./PosCheckoutRecoveryDetails";
import { CancelCheckoutOperation } from "./CancelCheckoutOperation";
import { reportSyncIssue } from "./report-sync-issue";
import { useDisplayCurrency } from "@/app/context/DisplayCurrencyContext";
import { Button } from "@/app/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/app/components/ui/dialog";

type Props = {
  siteId?: string;
  needsAccessCheck?: boolean;
  orderId?: string;
  rowId?: string;
  onOpenChange: (open: boolean) => void;
  onReloadOrder?: (orderId: string) => Promise<boolean> | boolean;
  onRegisterPayment?: (payment: ReplacementPayment, isCurrent: () => boolean) => Promise<boolean> | boolean;
  onContinueSelling?: () => void;
};

type ReviewAction = "refresh" | "check" | "reload" | "pay" | "cash" | "report";

function receivedCashEvidence({ row, order, error }: ReviewSnapshot) {
  if (error || row?.payload.kind !== "checkout" || !order?.currency || !canReviewReceivedCash(row, order)) return null;
  const amount = row.payload.data.payments?.reduce((sum, p) => sum + p.amount, 0);
  if (!amount || !Number.isFinite(amount) || amount <= 0) return null;
  return {
    amount: `${order.currency} ${amount.toFixed(2)}`,
    // Consent applies only to the attempt and evidence the cashier actually saw.
    key: JSON.stringify([row.id, row.clientMutationId, row.payload.data, posOrderVersion(order)]),
  };
}

function canReload(snapshot: ReviewSnapshot): boolean {
  return snapshot.row?.recoveryState === "rejected" && !!replacementCandidate(snapshot);
}

/** Review payment evidence without putting a paid or unresolved ticket back in the cart. */
export function PosOrderReviewDialog(props: Props) {
  return <OrderReviewSession key={`${props.siteId ?? ""}:${props.rowId ?? ""}:${props.orderId ?? ""}`} {...props} />;
}

function OrderReviewSession({ siteId, needsAccessCheck, orderId, rowId, onOpenChange, onReloadOrder, onRegisterPayment, onContinueSelling }: Props) {
  const { formatPrice } = useDisplayCurrency();
  const canRead = Boolean(siteId && (rowId || (orderId && !orderId.startsWith("local_"))));
  const [snapshot, setSnapshot] = useState<ReviewSnapshot>({ row: null, order: null, error: null });
  const [loading, setLoading] = useState(canRead);
  const [busy, setBusy] = useState<ReviewAction | null>(null);
  const [cashConsent, setCashConsent] = useState<string | null>(null);
  const [paymentConsent, setPaymentConsent] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const sessionRef = useRef({ active: false });

  useEffect(() => {
    const session = { active: true };
    sessionRef.current = session;
    if (canRead && siteId) {
      void readReview(siteId, rowId, orderId, () => session.active, row => {
        setSnapshot({ row, order: null, error: null });
      }).then((result) => {
        if (session.active) setSnapshot(result);
      }).catch(() => {
        if (session.active) setActionError("Unable to load the original queued attempt. Try refreshing the review.");
      }).finally(() => { if (session.active) setLoading(false); });
    }
    return () => { session.active = false; };
  }, [canRead, siteId, orderId, rowId]);

  function closeReview(continueSelling = false) {
    sessionRef.current.active = false;
    onOpenChange(false);
    if (continueSelling) onContinueSelling?.();
  }

  async function runAction(action: ReviewAction) {
    const session = sessionRef.current;
    if (!session.active || !siteId || busyRef.current || loading || (action === "cash" && !cashConsent) ||
      (action === "pay" && (!paymentConsent || needsAccessCheck))) return;
    busyRef.current = true;
    setBusy(action);
    setActionError(null);
    setCashConsent(null);
    setPaymentConsent(null);
    try {
      if (action === "report") {
        // Reporting checks the original row itself and does not require a readable server order.
        if (!rowId || !snapshot.row || !isActiveSyncFailure(snapshot.row) || isReportedSyncFailure(snapshot.row)) return;
        let outcome;
        try { outcome = await reportSyncIssue(siteId, rowId); }
        catch (failure) {
          if (session.active) setActionError(`Unable to confirm the support report. ${failure instanceof Error ? failure.message : "Try again later."}`);
          return;
        }
        if (!session.active) return;
        if (outcome === "changed") setActionError("The operation changed. Review its current status.");
        if (outcome === "not_cleared") {
          setActionError("Support accepted the report, but this device could not confirm that the alert was cleared. Refresh the review and try again if the alert remains.");
          return;
        }
      }
      let result = await readReview(siteId, rowId, orderId, () => session.active);
      if (!session.active) return;
      if (action === "cash") {
        if (!rowId || receivedCashEvidence(result)?.key !== cashConsent) {
          setSnapshot(result);
          setActionError("Payment details changed. Review the current amounts and items before retrying. Do not collect cash again.");
          return;
        }
        try {
          await recoverReceivedCash(siteId, rowId);
        } catch {
          if (session.active) setActionError("Cash recovery is not confirmed. Check payment status. Do not collect cash again.");
        }
        if (!session.active) return;
        result = await readReview(siteId, rowId, orderId, () => session.active);
        if (!session.active) return;
      } else if (action !== "refresh" && action !== "report") {
        if (!rowId || !result.row) throw new Error("Attempt unavailable");
        if (result.row.status !== "failed") {
          setSnapshot(result);
          return;
        }
        if ((action === "reload" && !canReload(result)) || (action === "pay" &&
          (paymentConsent !== paymentConsentKey(replacementCandidate(result)) || receivedCashEvidence(result)))) {
          setSnapshot(result);
          setActionError("The order or payment details changed. Review the current attempt before continuing.");
          return;
        }
        const evidence = await reconcilePosCheckout(siteId, rowId);
        if (!session.active) return;
        result = await readReview(siteId, rowId, orderId, () => session.active);
        if (!session.active) return;
        setSnapshot(result);
        if ((action === "reload" || action === "pay") && !confirmedRejectedPayment(result, evidence)) {
          setActionError("A new confirmation requires a verified rejection and an available unpaid order.");
          return;
        }
      }
      setSnapshot(result);
      if ((action === "reload" || action === "pay") && canReload(result) && result.order) {
        const payment = replacementCandidate(result);
        if (action === "pay" && (!payment || paymentConsentKey(payment) !== paymentConsent)) {
          setActionError("The order or payment details changed. Review the current attempt before continuing.");
          return;
        }
        let loaded;
        try {
          loaded = action === "pay" ? payment && await onRegisterPayment?.(payment, () => session.active)
            : await onReloadOrder?.(result.order.id);
        } catch {
          if (session.active) setActionError("Unable to open the order. Verify POS access and check the queue for other unsettled operations on this order before trying again.");
          return;
        }
        if (!session.active) return;
        if (loaded) closeReview(true);
        else setActionError("Unable to open the order. Wait for POS access and the catalog to be ready, then refresh this review.");
      }
    } catch {
      if (session.active) setActionError(action === "cash"
        ? "Unable to verify the current payment details. Refresh the review. Do not collect cash again."
        : action === "refresh" || action === "report"
        ? "Unable to refresh the review. Keep the original queued attempt and try again."
        : "Unable to check payment status. Keep the original queued attempt and try again.");
    } finally {
      if (session.active) { busyRef.current = false; setBusy(null); }
    }
  }

  const { row, order, error } = snapshot;
  const cash = receivedCashEvidence(snapshot);
  const paymentKey = paymentConsentKey(replacementCandidate(snapshot));
  const reviewingCheckout = row?.payload.kind === "checkout";
  const showOtherActions = reviewingCheckout && !cash && row.status !== "synced";
  const canCancel = !loading && showOtherActions && !row.resultSaleId && !row.recoverySaleId && row.recoveryState !== "rejected" && row.recoveryState !== "payment_recorded";
  const due = order ? posOrderAmountDue(order) : null;
  const payments = order?.sales?.payments;
  const recorded = Array.isArray(payments)
    ? payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0) : null;
  const money = (value: number | null) => value === null
    ? "Not available" : row && order?.currency ? `${order.currency} ${value.toFixed(2)}` : formatPrice(value, order?.currency || undefined);

  return (
    <Dialog open={Boolean(rowId || orderId)} onOpenChange={(open) => { if (!open) closeReview(); }}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Review order</DialogTitle>
          <DialogDescription>
            {row?.payload.kind === "update_order_notes" ? "Compare the queued note with the current order."
              : cash ? "Review the original order and the cash already received before syncing."
              : row?.status === "synced" ? "The original checkout is synchronized. No further payment is needed for this attempt."
              : "Resolve the original payment attempt using server evidence. Register payment opens the payment form; cancellation requires server confirmation and never refunds a recorded payment."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {rowId && needsAccessCheck && <div className="space-y-2 text-sm">
            <p>This device is online, but POS access has not been verified. Verify access, then try the action again.</p>
            <Button variant="outline" onClick={requestPosAccessRecheck}>Verify POS access</Button>
          </div>}
          {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
          {reviewingCheckout && (row.status === "pending" || row.status === "syncing") && <p className="text-sm">
            This operation is waiting to sync or is still syncing. Wait for sync to finish, then refresh
            this review. Checking a payment must not replace the first submission of a queued sale.
          </p>}
          {reviewingCheckout && row.status !== "synced" && <p className="text-sm text-muted-foreground">
            Pending payment is isolated to the affected order, not the entire POS. Continue selling leaves
            your current cart unchanged. Use New Order for another customer; do not re-enter this uncertain payment as a new sale.
          </p>}
          {rowId && onReloadOrder && canReload(snapshot) && <p className="text-sm">
            Reload order for new confirmation replaces the current cart with this unpaid order.
            Review it before confirming a new payment. The original attempt will not be replayed or removed.
          </p>}
          {canCancel && siteId && <CancelCheckoutOperation disabled={Boolean(busy)}
            key={`${siteId}:${row.id}`} siteId={siteId} rowId={row.id}
            onResolved={() => { void runAction("refresh"); }} />}
          {row && onRegisterPayment && showOtherActions && <section className="space-y-2 text-sm" aria-label="Register a replacement payment">
            {paymentKey ? <label className="flex items-start gap-2">
                <input type="checkbox" checked={paymentConsent === paymentKey} disabled={Boolean(busy) || needsAccessCheck} onChange={(event) => setPaymentConsent(event.target.checked ? paymentKey : null)} />
              <span>Replace the current cart only if the server confirms the original attempt was rejected. Open the payment form for the registered items; queued changes are not carried over. I will check any money already received before confirming.</span>
            </label> : <p>{row.recoveryState === "payment_recorded"
              ? "The original payment was recorded. Do not collect it again, even if the order still shows a balance. Send the issue to support for review."
              : row.recoveryState === "rejected"
              ? "The original attempt is closed. Refresh the order: payment requires a verified outstanding balance and complete order items."
              : "An unpaid balance does not confirm the previous payment failed. Check payment status or cancel the original attempt before registering a payment."}</p>}
            <Button disabled={loading || Boolean(busy) || needsAccessCheck || !paymentKey || paymentConsent !== paymentKey}
              onClick={() => { void runAction("pay"); }}>{busy === "pay" ? "Preparing payment…" : "Register payment"}</Button>
          </section>}
          {row && isActiveSyncFailure(row) && (isReportedSyncFailure(row)
            ? <p role="status" className="text-sm">Reported to support. Only the alert was cleared; the operation remains in the queue.</p>
            : <section className="space-y-2 text-sm" aria-label="Technical support">
                <Button variant="outline" disabled={loading || Boolean(busy)} onClick={() => { void runAction("report"); }}>
                  {busy === "report" ? "Sending to support…" : "Clear & send to technical support"}
                </Button>
                <p>{reviewingCheckout ? "Send order references, item quantities and queued payment details to support." : "Send order references and the failure category to support, without the note text."} This clears only the alert; it does not cancel the order or change its payment status.</p>
              </section>)}
          {row?.payload.kind === "update_order_notes" && <section className="space-y-1 text-sm">
            <h3 className="font-medium">Queued note</h3><p className="whitespace-pre-wrap">{row.payload.data.notes || "(Empty note)"}</p>
          </section>}
          {row && <PosCheckoutRecoveryDetails row={row} order={order} currency={cash ? order?.currency : undefined} />}
          {!loading && !order && !error && !actionError && <p role={row ? "status" : "alert"} className="text-sm text-muted-foreground">
            No server order is available yet. {row ? "The original operation is shown from this device." : "Keep the queued operation and check payment status."}
          </p>}
          {loading ? <p role="status" className="text-sm text-muted-foreground">Loading review…</p>
            : error ? <p role="alert" className="text-sm text-destructive">{error}</p>
            : order && <>
              <dl className="space-y-2 text-sm break-words">
                {[
                  ["Order", order.order_number || order.id],
                  ["Order ID", order.id],
                  ["Sale ID", order.sale_id || "Not available"],
                  ["Order status", order.status],
                  ["Payment status", isPosOrderPaid(order) ? "Paid" : due === null ? "Not confirmed" : "Unpaid"],
                  ["Registered order total", money(Number(order.total))],
                  ["Recorded payments", money(recorded)],
                  ["Balance due", money(due)],
                ].map(([name, value]) => <div key={name} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{name}</dt><dd className="text-right">{value}</dd>
                </div>)}
              </dl>
              {order.notes && <div className="text-sm"><h3 className="font-medium">Notes</h3><p>{order.notes}</p></div>}
              <div className="space-y-2 text-sm">
                <h3 className="font-medium">Registered order items</h3>
                {order.sale_order_items.length ? <ul className="space-y-2">
                  {order.sale_order_items.map((line) => <li key={line.id} className="flex justify-between gap-4">
                    <span>{line.name}<span className="block text-xs text-muted-foreground">{line.status || "Not available"}</span></span>
                    <span>{Number(line.quantity)} × {money(Number(line.unit_price))}</span>
                  </li>)}
                </ul> : <p className="text-muted-foreground">No order items available.</p>}
              </div>
            </>}
          {cash && <section className="space-y-2 text-sm" aria-label="Original cash payment">
            <h3 className="font-medium">Cash already received</h3>
            <p>Compare the registered order with the queued items. The queued payment may include items added after the order was registered. Sync only if the queued items and cash match the sale you made. Do not collect cash again.</p>
            <label className="flex items-start gap-2">
              <input type="checkbox" disabled={Boolean(busy)} checked={cashConsent === cash.key}
                onChange={(event) => setCashConsent(event.target.checked ? cash.key : null)} />
              <span>I checked the amount and currency and already received exactly {cash.amount} in cash for this order.</span>
            </label>
            <Button disabled={Boolean(busy) || cashConsent !== cash.key}
              onClick={() => { void runAction("cash"); }}>{busy === "cash" ? "Syncing received cash…" : "Sync received cash"}</Button>
          </section>}
        </DialogBody>
        <DialogFooter className="sm:flex-wrap">
          <Button variant="outline" disabled={!canRead || loading || Boolean(busy)}
            onClick={() => { void runAction("refresh"); }}>Refresh order</Button>
          {reviewingCheckout && row.status === "failed" && <Button variant="outline"
            disabled={!siteId || loading || Boolean(busy)} onClick={() => { void runAction("check"); }}>
            {busy === "check" ? "Checking payment status…" : "Check payment status"}
          </Button>}
          {rowId && onReloadOrder && showOtherActions && <Button variant="outline"
            disabled={loading || Boolean(busy) || !canReload(snapshot)} onClick={() => { void runAction("reload"); }}>
            {busy === "reload" ? "Reloading order…" : "Reload order for new confirmation"}
          </Button>}
          <Button onClick={() => closeReview(Boolean(rowId))}>{rowId ? "Continue selling" : "Close review"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}