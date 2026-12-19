import { reconcilePosCheckout } from "./local/checkout-recovery";
import { cancelPosCheckout } from "./local/cancel-checkout";
import { readReview, type ReviewSnapshot } from "./local/read-queued-order-review";
import { canReviewReceivedCash } from "./local/received-cash-review";
import { confirmedRejectedPayment, paymentConsentKey } from "./replacement-payment";
import { registrationPlan } from "./sync-case";
import type { PosCheckoutRecovery } from "./checkout-recovery-types";

export function registrationIdentity(snapshot: ReviewSnapshot) {
  const plan = registrationPlan(snapshot);
  if (!plan) return null;
  return plan.kind === "order" ? paymentConsentKey(plan.payment) : JSON.stringify([plan.row.id, plan.row.payload]);
}

export function outcomeMessage(outcome: PosCheckoutRecovery) {
  switch (outcome.state) {
    case "completed": return "Already completed. The original checkout was restored, not charged again.";
    case "payment_recorded": return "The receipt is recorded. Checkout still needs review. Do not collect again.";
    case "processing": return "The original checkout is still processing. Check again before collecting.";
    case "not_found": return "The original attempt could not be verified. Keep it for reconciliation.";
    case "review_required": return "The server could not rule out a partial checkout. Compare the order and register before collecting.";
    case "rejected": return "Attempt closed. No payment was recorded.";
  }
}

/** Only explicit replacement consent authorizes closing an unresolved attempt.
 * Neither status reads nor opening Review can cancel an operation. */
export async function resolveRegistration(snapshot: ReviewSnapshot, isCurrent: () => boolean, replace: boolean) {
  const original = snapshot.row;
  const identity = registrationIdentity(snapshot);
  if (!original || !identity || !isCurrent()) return;
  const { id, siteId } = original;
  const read = () => readReview(siteId, id, undefined, isCurrent);
  let fresh = await read();
  const changed = () => registrationIdentity(fresh) !== identity || canReviewReceivedCash(fresh.row, fresh.order);
  const stop = (message: string) => ({ snapshot: fresh, message, plan: null });
  if (!isCurrent()) return;
  if (changed()) return stop("Order details changed. Review the updated items and balance.");
  let evidence = await reconcilePosCheckout(siteId, id);
  if (!isCurrent()) return;
  if (replace && original.recoveryState !== "rejected" && fresh.row?.recoveryState !== "rejected" &&
    ["not_found", "review_required", "processing"].includes(evidence.state) && !evidence.saleId && !evidence.result) {
    fresh = await read();
    if (!isCurrent()) return;
    if (changed() || (evidence.orderId && evidence.orderId !== fresh.order?.id)) {
      return stop("Order details changed. Review the updated items and balance.");
    }
    // The cancellation RPC serializes against delayed commits. Only its verified
    // terminal rejection permits a new tender; a missing result is never enough.
    evidence = await cancelPosCheckout(siteId, id, "Cashier confirmed replacement via Register payment");
    if (!isCurrent()) return;
  }
  fresh = await read();
  if (!isCurrent()) return;
  if (evidence.state !== "rejected") return stop(outcomeMessage(evidence));
  const plan = registrationPlan(fresh);
  if (!plan || changed() || fresh.row?.recoveryState !== "rejected" || evidence.saleId || evidence.result ||
    (plan.kind === "draft" ? !!evidence.orderId : !confirmedRejectedPayment(fresh, evidence))) {
    return stop("The original attempt closed, but the order changed. Review it again before taking payment.");
  }
  return { snapshot: fresh, plan, message: null };
}