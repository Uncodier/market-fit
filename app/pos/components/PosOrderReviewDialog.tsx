"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import type { ReplacementPayment } from "../replacement-payment";
import type { PosOutboxRow } from "../local/types";
import { readReview, type ReviewSnapshot } from "../local/read-queued-order-review";
import { reconcilePosCheckout } from "../local/checkout-recovery";
import { registrationIdentity, resolveRegistration, outcomeMessage } from "../resolve-registration";
import { registrationBlock, registrationPlan, syncCase } from "../sync-case";
import { requestPosAccessRecheck } from "../local/access-recheck";
import { canReviewReceivedCash, recoverReceivedCash } from "../local/recover-received-cash";
import { posOrderVersion } from "../order-version";
import { CheckoutReferences, PosCheckoutRecoveryDetails, ServerOrderDetails, paymentSummary } from "./PosCheckoutRecoveryDetails";
import { CancelCheckoutOperation, cancellationMessage } from "./CancelCheckoutOperation";
import { reportSyncIssue, reportMessage } from "./report-sync-issue";
import { useSyncNotice } from "./useSyncNotice";

type Props = {
  siteId?: string;
  needsAccessCheck?: boolean;
  orderId?: string;
  rowId?: string;
  onOpenChange: (open: boolean) => void;
  onReloadOrder?: (orderId: string) => Promise<boolean> | boolean;
  onRegisterPayment?: (payment: ReplacementPayment, isCurrent: () => boolean) => Promise<boolean> | boolean;
  onRegisterDraft?: (row: PosOutboxRow, isCurrent: () => boolean) => Promise<boolean>;
  onContinueSelling?: () => void;
};

type Action = "refresh" | "check" | "pay" | "reload" | "cash" | "report";
function receivedCash({ row, order, error }: ReviewSnapshot) {
  if (error || !row || !order?.currency || !canReviewReceivedCash(row, order)) return null;
  return { key: JSON.stringify([row.id, row.payload, posOrderVersion(order)]), amount: `${order.currency} ${paymentSummary(row).total}` };
}

export function PosOrderReviewDialog(props: Props) {
  if (!props.orderId && !props.rowId) return null;
  return <Review key={JSON.stringify([props.siteId, props.rowId, props.orderId])} {...props} />;
}

function Review({ siteId, rowId, orderId, onOpenChange, onReloadOrder, onRegisterPayment, onRegisterDraft, onContinueSelling, needsAccessCheck }: Props) {
  const canRead = !!siteId && !!(rowId || (orderId && !orderId.startsWith("local_")));
  const [snapshot, setSnapshot] = useState<ReviewSnapshot>({ row: null, order: null, error: null });
  const [loading, setLoading] = useState(canRead);
  const [busy, setBusy] = useState<Action | null>(null);
  const [editing, setEditing] = useState(false);
  const [consent, setConsent] = useState<string | null>(null);
  const [notice, setNotice] = useSyncNotice();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [notice]);
  const [failure, setFailure] = useState<string>();
  const scope = useRef({ active: false, busy: false });
  useEffect(() => {
    const session = { active: true, busy: false };
    scope.current = session;
    if (canRead && siteId) {
      void readReview(siteId, rowId, orderId, () => session.active, row => setSnapshot({ row, order: null, error: null }))
        .then(next => { if (session.active) setSnapshot(next); })
        .catch(() => { if (session.active) setFailure("Unable to load the queued operation. Refresh the review."); })
        .finally(() => { if (session.active) setLoading(false); });
    }
    return () => { session.active = false; };
  }, [canRead, siteId, rowId, orderId]);

  const { row, order, error } = snapshot;
  const info = row && syncCase(row);
  const cash = receivedCash(snapshot);
  const plan = registrationPlan(snapshot);
  const paymentKey = registrationIdentity(snapshot);
  const canRegister = plan && (plan.kind === "draft" ? onRegisterDraft : onRegisterPayment);
  const canReload = plan?.kind === "order" && row?.recoveryState === "rejected" && onReloadOrder;
  const locked = loading || !!busy;
  const remoteBlocked = locked || !!needsAccessCheck;
  const confirmingPayment = !!paymentKey && consent === paymentKey;
  const closing = editing && info?.canCancel;
  const close = (sell = false) => {
    scope.current.active = false;
    onOpenChange(false);
    if (sell) onContinueSelling?.();
  };

  async function run(action: Action, message?: string, temporary = false) {
    const session = scope.current;
    const current = () => session.active;
    if (!siteId || loading || !current() || session.busy || (needsAccessCheck && action !== "refresh")) return;
    const read = () => readReview(siteId, rowId, orderId, current);
    session.busy = true;
    setBusy(action); setFailure(undefined); setNotice(message, temporary); setConsent(null);
    try {
      if (action === "pay" || action === "reload") {
        if (action === "pay" ? !confirmingPayment : !canReload) return;
        const next = await resolveRegistration(snapshot, current, action === "pay");
        if (!next || !current()) return;
        setSnapshot(next.snapshot);
        if (!next.plan) { setNotice(next.message); return; }
        const loaded = next.plan.kind === "draft" ? await onRegisterDraft?.(next.plan.row, current)
          : action === "pay" ? await onRegisterPayment?.(next.plan.payment, current) : await onReloadOrder?.(next.plan.payment.order.id);
        if (!current()) return;
        if (loaded) close(true);
        else setFailure("Could not restore the cart. Check catalog availability and other attempts for this order.");
        return;
      }
      if (action === "report" && row && info?.canReport) {
        const outcome = await reportSyncIssue(siteId, row.id);
        if (!current()) return;
        setNotice(reportMessage(outcome), outcome === "reported");
      }
      if (action === "check" || action === "cash") {
        const fresh = await read();
        if (!current()) return;
        if (action === "cash") {
          if (!rowId || !consent || receivedCash(fresh)?.key !== consent) {
            setSnapshot(fresh); setFailure("Payment details changed. Review the items and cash before continuing."); return;
          }
          try { await recoverReceivedCash(siteId, rowId); }
          catch { if (current()) setFailure("Cash sync is unconfirmed. Do not collect cash again."); }
        } else {
          if (!fresh.row || !syncCase(fresh.row).canCheck) { setSnapshot(fresh); return; }
          const outcome = await reconcilePosCheckout(siteId, fresh.row.id);
          if (current()) setNotice(outcomeMessage(outcome));
        }
      }
      if (current()) {
        const next = await read();
        if (current()) setSnapshot(next);
      }
    } catch (e) {
      if (current()) setFailure(action === "report" && e instanceof Error ? `Support report: ${e.message}`
        : action === "check" ? "Unable to check payment status. Try again."
        : action === "pay" ? "Payment not opened. Verify the original attempt and related orders before retrying."
        : "Unable to refresh the review. Keep the original queued attempt and try again.");
    } finally {
      session.busy = false;
      if (current()) setBusy(null);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent size="lg">
      <DialogHeader className="py-3">
        <DialogTitle>Review order</DialogTitle>
        <DialogDescription>{info?.checkout ? info.label : row ? "Queued order notes" : "Order details"}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4 px-4 text-sm sm:px-6 [&_button]:whitespace-normal">
        {needsAccessCheck && <Button variant="outline" size="sm" onClick={requestPosAccessRecheck}>Verify POS access</Button>}
        {loading && <p role="status">Loading review…</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {info?.checkout && !notice && <p>{info.description}</p>}
        {notice && <p ref={noticeRef} role="status" className="rounded-lg bg-muted p-3">{notice}</p>}
        {!loading && !order && !error && !failure && <p role={row ? "status" : "alert"}>No server order is available yet.</p>}
        <div className={row && order ? "grid gap-3 sm:grid-cols-2" : ""}>
          {row && <PosCheckoutRecoveryDetails row={row} order={order} />}
          {order && <ServerOrderDetails order={order} />}
        </div>
        {failure && <p role="alert" className="text-destructive">{failure}</p>}
        {cash && <section className="space-y-2 rounded-xl border p-3">
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" disabled={remoteBlocked} checked={consent === cash.key}
            onChange={event => setConsent(event.target.checked ? cash.key : null)} />
            I checked the items and already received exactly {cash.amount} in cash.</label>
          <Button disabled={remoteBlocked || consent !== cash.key} onClick={() => void run("cash")}>
            {busy === "cash" ? "Syncing received cash…" : "Sync received cash"}</Button>
        </section>}
        {confirmingPayment && !closing && <section className="space-y-3 rounded-xl border p-3">
          <p>{row?.recoveryState !== "rejected" && "Close the original attempt only if the server can rule out a payment. "}
            Replace the current cart with {plan?.kind === "draft" ? "the queued items at current catalog prices" : "the registered items, without unsaved changes"} and open the payment form? No payment is submitted here.</p>
          <div className="flex flex-wrap gap-2"><Button size="sm" disabled={remoteBlocked} onClick={() => void run("pay")}>Confirm replacement</Button>
            <Button size="sm" variant="outline" onClick={() => setConsent(null)}>Keep current cart</Button></div>
        </section>}
        {!loading && !cash && info?.checkout && row?.status === "failed" && !plan && !error &&
          !["recorded", "partial", "recovering"].includes(info.state) && <p>{registrationBlock(snapshot)}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {!closing && !confirmingPayment && <>
            {!cash && canRegister && <Button size="sm" disabled={remoteBlocked} onClick={() => setConsent(paymentKey)}>
              {busy === "pay" ? "Preparing payment…" : "Register payment"}</Button>}
            {!cash && canReload && <Button size="sm" variant="outline" disabled={remoteBlocked} onClick={() => void run("reload")}>Reload order for new confirmation</Button>}
            {info?.canCheck && <Button size="sm" variant="outline" disabled={remoteBlocked} onClick={() => void run("check")}>
              {busy === "check" ? "Checking payment status…" : "Check payment status"}</Button>}
          </>}
          {!cash && row && info?.canCancel && siteId && !confirmingPayment && <CancelCheckoutOperation disabled={remoteBlocked} siteId={siteId} rowId={row.id}
            hasPayment={!!info.checkout?.payments?.length || !!info.checkout?.paymentMethod}
            onEditing={open => { setEditing(open); setFailure(undefined); setNotice(undefined); }} onResolved={outcome => void run("refresh", cancellationMessage(outcome), outcome.state === "rejected")} />}
        </div>
        {row && info && <div className="space-y-2 border-t pt-3">
          {info.reported && <p className="text-xs text-muted-foreground">Reported to support</p>}
          {info.cleared && !info.reported && <p className="text-xs">Alert cleared · Email not confirmed</p>}
          {info.canReport && !closing && !confirmingPayment && <Button size="sm" variant="ghost" disabled={remoteBlocked} onClick={() => void run("report")}>
            {busy === "report" ? "Sending to support…" : info.cleared ? "Retry support email" : "Report to support & dismiss alert"}</Button>}
          <CheckoutReferences row={row} />
        </div>}
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap justify-end px-3 py-3 sm:px-6">
        <Button size="sm" variant="outline" disabled={!canRead || locked || !!closing} onClick={() => void run("refresh")}>Refresh order</Button>
        <Button size="sm" variant="outline" onClick={() => close(!!rowId)}>{rowId ? "Continue selling" : "Close review"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}