import { isActiveSyncFailure, isClearedSyncFailure, isRecoveringCheckout, isReportedSyncFailure } from "./local/reported-sync-failure";
import type { PosOutboxRow } from "./local/types";
import type { ReviewSnapshot } from "./local/read-queued-order-review";
import { isPosOrderPaid, posOrderAmountDue } from "./open-orders";
import { replacementCandidate } from "./replacement-payment";

/** One decision for the queue and the detail view. Email disposition is never
 * financial evidence. A sale reference alone is not a completed checkout. */
export function syncCase(row: PosOutboxRow) {
  const checkout = row.payload.kind === "checkout" ? row.payload.data : null;
  const reported = isReportedSyncFailure(row);
  const cleared = isClearedSyncFailure(row);
  const active = isActiveSyncFailure(row);
  const closed = row.recoveryState === "rejected";
  const paid = row.recoveryState === "payment_recorded";
  const linkedSale = !!(row.resultSaleId || row.recoverySaleId);
  const state = row.status === "synced" ? "synced" : closed ? "closed" : paid ? "recorded"
    : isRecoveringCheckout(row) ? "recovering" : row.status !== "failed" ? row.status : !checkout ? "failed" : linkedSale ? "partial"
      : row.checkoutObservation ?? "review_required";
  const [label, description] = {
    synced: ["Synced", "Confirmed by the server"],
    closed: ["Closed", row.orderCancelled ? "Order cancelled. No payment recorded for this attempt." : "No payment recorded for this attempt."],
    recorded: ["Payment recorded", "Payment is recorded, but checkout did not finish. Do not charge again."],
    partial: ["Check finalization", "A sale exists. Verify the receipt before taking any further payment."],
    pending: ["Pending", "Saved on this device. Waiting for sync."],
    syncing: ["Syncing", "Waiting for the server to respond."],
    recovering: ["Recovering", "Checking the original operation automatically. Do not collect again."],
    processing: ["Processing", "The server is still processing this attempt. Do not charge again."],
    not_found: ["No server record", "The original attempt must be blocked before replacement."],
    review_required: ["Needs attention", "Checkout is unconfirmed. Check the original attempt before collecting again."],
    failed: ["Needs attention", "This update was not confirmed."],
  }[state];
  return {
    state, label, description, reported, cleared, checkout,
    canReport: active && !reported && state !== "recovering",
    canCancel: !!checkout && !linkedSale && !paid && !closed && row.status !== "synced",
    canCheck: !!checkout && (row.status === "failed" || row.status === "syncing"),
    reviewOrderId: row.recoveryOrderId || row.resultOrderId || checkout?.existingOrderId ||
      (row.payload.kind === "update_order_notes" ? row.payload.data.orderId : undefined),
  };
}

export function registrationPlan(snapshot: ReviewSnapshot) {
  const { row, order, error } = snapshot;
  if (!row || row.orderCancelled || row.status !== "failed" || row.payload.kind !== "checkout" || error) return null;
  const { checkout, state } = syncCase(row);
  if (!checkout || state === "recorded" || state === "partial" || state === "recovering") return null;
  const payment = replacementCandidate(snapshot);
  if (payment) return { kind: "order" as const, payment };
  if (!order && !checkout.existingOrderId && !checkout.expectedOrderVersion && !row.resultOrderId && !row.recoveryOrderId &&
    checkout.source === "pos" && checkout.lines?.length && checkout.siteId === row.siteId && checkout.userId &&
    checkout.clientMutationId === row.clientMutationId) return { kind: "draft" as const, row };
  return null;
}

export function registrationBlock({ order, error }: ReviewSnapshot) {
  if (error) return "Refresh the order to verify its balance.";
  if (!order) return "The saved order could not be linked to a payable cart.";
  if (isPosOrderPaid(order)) return "This order is already paid. Do not charge it again.";
  if (order.status === "cancelled") return "The order was cancelled.";
  if (posOrderAmountDue(order) === null) return "The server has not confirmed the outstanding balance.";
  return "Check the saved items and order references before collecting payment.";
}