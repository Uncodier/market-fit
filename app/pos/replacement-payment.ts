import { isPosOpenOrder, posOrderAmountDue } from "./open-orders";
import { hasPosOrderCartSnapshot } from "./order-session";
import type { ReviewSnapshot } from "./local/read-queued-order-review";
import type { PosOutboxRow } from "./local/types";
import { posOrderVersion } from "./order-version";

export type ReplacementPayment = { row: PosOutboxRow; order: NonNullable<ReviewSnapshot["order"]> };

/** Eligibility to check, NOT evidence that the attempt failed before collection. */
export function replacementCandidate({ row, order, error }: ReviewSnapshot): ReplacementPayment | null {
  if (error || !row || row.status !== "failed" || row.kind !== "checkout" || row.payload.kind !== "checkout" ||
    row.recoveryState === "payment_recorded" || row.recoverySaleId || row.resultSaleId || !order) return null;
  const data = row.payload.data;
  const id = data.existingOrderId;
  if (typeof id !== "string" || !id || data.source !== "pos" || data.siteId !== row.siteId || order.site_id !== row.siteId ||
    !row.clientMutationId || row.clientMutationId !== data.clientMutationId ||
    order.id.startsWith("local_") || (!id.startsWith("local_") && id !== order.id) ||
    [row.recoveryOrderId, row.resultOrderId].some(link => link && link !== order.id)) return null;
  const due = posOrderAmountDue(order);
  return due !== null && due > 0.009 && isPosOpenOrder(order) && hasPosOrderCartSnapshot(order) ? { row, order } : null;
}

/** Ignore diagnostic/recovery state updates, but never transfer consent to another cart or attempt. */
export function paymentConsentKey(payment: ReplacementPayment | null): string | null {
  return payment && JSON.stringify([payment.row.id, payment.row.payload, posOrderVersion(payment.order)]);
}

/** The authoritative status must bind this rejection to the same server order. */
export function confirmedRejectedPayment(snapshot: ReviewSnapshot, evidence: import("./checkout-recovery-types").PosCheckoutRecovery): boolean {
  const candidate = replacementCandidate(snapshot);
  return !!candidate && candidate.row.recoveryState === "rejected" && evidence.state === "rejected" &&
    evidence.orderId === candidate.order.id && !evidence.saleId && !evidence.result;
}