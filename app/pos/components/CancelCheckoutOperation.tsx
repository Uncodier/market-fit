"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { cancelPosCheckout } from "../local/cancel-checkout";
import { waitForSyncDialog } from "./sync-dialog-wait";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";

type Props = {
  siteId: string; rowId: string; onResolved: (outcome: PosCheckoutRecovery) => void; disabled?: boolean;
  onEditing?: (editing: boolean) => void;
  hasPayment?: boolean;
  label?: (key: string, fallback: string) => string;
};

export function cancellationMessage(outcome: PosCheckoutRecovery, label?: Props["label"]) {
  const key = outcome.state !== "rejected" ? outcome.state : !outcome.orderCancelled ? "cleared" : outcome.orderId ? "cancelled" : "draft";
  const fallback = cancellationText(outcome);
  return label?.(`pos.queue.cancel.${key}`, fallback) ?? fallback;
}

function cancellationText({ state, orderCancelled, orderId }: PosCheckoutRecovery) {
  switch (state) {
    case "rejected": return orderCancelled
      ? orderId ? "Order and payment attempt cancelled. No refund was issued." : "Draft cancelled before the order was created. No payment recorded."
      : "Payment attempt cleared. Check the current balance and any money received before retrying from History or Orders.";
    case "completed": return "Already completed. The original checkout was restored, not cancelled. Do not collect again.";
    case "payment_recorded": return "Not cancelled. Payment was recorded. Review the receipt and do not collect again.";
    case "processing": return "Not cancelled. Checkout is still processing. Check payment status again before continuing.";
    case "not_found": return "Not cancelled. The server could not verify the original attempt. Ask a manager to reconcile it. Do not collect again.";
    case "review_required": return "Not cancelled. The server could not rule out a partial checkout. Review the order and register receipts. Do not collect again.";
  }
}

export function CancelCheckoutOperation(props: Props) {
  // Confirmation and any in-flight response belong only to this attempt.
  return <CancelAttempt key={JSON.stringify([props.siteId, props.rowId])} {...props} />;
}

function CancelAttempt({ siteId, rowId, onResolved, disabled = false, onEditing, hasPayment, label = (_, fallback) => fallback }: Props) {
  const reasonId = useId();
  const panel = useRef<HTMLElement>(null);
  const [confirming, setConfirming] = useState<"order" | "payment" | null>(null);
  const clear = confirming === "payment";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef({ active: true, busy: false });
  useEffect(() => {
    if (confirming) panel.current?.scrollIntoView?.({ block: "nearest" });
  }, [confirming, error]);
  useEffect(() => {
    const session = { active: true, busy: false };
    sessionRef.current = session;
    return () => { session.active = false; };
  }, [siteId, rowId]);
  async function cancel() {
    const session = sessionRef.current;
    if (disabled || !session.active || session.busy || !confirming || (!clear && !reason.trim())) return;
    session.busy = true;
    setBusy(true);
    setError(null);
    try {
      const outcome = await waitForSyncDialog(clear
        ? cancelPosCheckout(siteId, rowId, "Cashier cleared failed payment for later retry")
        : cancelPosCheckout(siteId, rowId, reason, true),
        "Cancellation is not confirmed yet. Check payment status before collecting again.");
      if (!session.active) return;
      setConfirming(null);
      setReason("");
      onEditing?.(false);
      onResolved(outcome);
    } catch (failure) {
      if (session.active) setError(failure instanceof Error ? failure.message : "Unable to confirm cancellation. Check payment status.");
    } finally {
      if (session.active) { session.busy = false; setBusy(false); }
    }
  }
  return <section ref={panel} className={confirming ? "w-full min-w-0 scroll-my-2 space-y-2" : "flex min-w-0 flex-wrap gap-1.5 sm:ml-auto"} aria-label="Resolve queued operation">
    {!confirming ? <>
      {hasPayment && <Button type="button" size="sm" variant="outline" disabled={disabled}
        onClick={() => { setConfirming("payment"); onEditing?.(true); }}>{label("pos.queue.clear", "Clear payment")}</Button>}
      <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={disabled}
        onClick={() => { setConfirming("order"); onEditing?.(true); }}>{label("pos.queue.cancelOrder", "Cancel order and payment")}</Button>
    </> : <>
      {clear ? <p className="text-sm">{label("pos.queue.clearWarning", "Close only this failed payment attempt. Keep the order for later payment. No charge or refund will be made. If you received money, check the receipt instead.")}</p> : <>
        <p className="text-sm">{label("pos.queue.cancelWarning", "Cancel the entire unpaid order and close this attempt. This cannot be undone and does not refund money. If you received money, check the receipt instead.")}</p>
        <Label htmlFor={reasonId}>{label("pos.queue.reason", "Cancellation reason")}</Label>
        <Input autoFocus id={reasonId} value={reason} maxLength={500} required placeholder={label("pos.queue.why", "Why are you cancelling?")}
          disabled={busy} onChange={(event) => setReason(event.target.value)} />
      </>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="destructive" data-permission="update" disabled={disabled || busy || (!clear && !reason.trim())} onClick={() => { void cancel(); }}>
          {busy ? label("pos.queue.checking", "Checking payment…") : clear ? label("pos.queue.confirmClear", "Confirm clear payment") : label("pos.queue.confirmCancel", "Confirm cancellation")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setConfirming(null); onEditing?.(false); setError(null); setReason(""); }}>{label("pos.queue.keep", "Keep operation")}</Button>
      </div>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}