import { posOperationCheckoutSchema } from "./operation-schemas";
import { receiptStatusRequest } from "./checkout-status-input";
import { posOperationRecoverySchema } from "./operation-response";
import type { CheckoutLine } from "@/app/commerce/checkout-types";

export function checkoutLineEvidence(lines: CheckoutLine[]) {
  return lines.flatMap(line => [
    { key: line.clientLineKey, id: line.catalogItemId, quantity: line.quantity },
    ...(line.modifiers ?? []).map(mod => ({ key: `${line.clientLineKey}:mod:${mod.groupId || "g"}:${mod.catalogItemId}`,
      id: mod.catalogItemId, quantity: mod.quantity * line.quantity })),
  ]);
}

// Only a complete, device-stamped snapshot can fence a never-admitted checkout.
// Contact capture, local dependency substitution and reservations are excluded.
export const cancelOriginalCheckoutSchema = posOperationCheckoutSchema.refine(p =>
  !!p.posOperationIdentity && !!p.userId && !p.paymentMethod &&
  (p.payments?.length ? (p.intent === "pay" || p.intent === "complete") :
    !p.registerSessionId && (p.intent === "send" || p.intent === "draft")) &&
  !p.recoverReceivedCash && !p.existingReservationId && !(p.customerName && p.customerEmail && !p.leadId) &&
  !p.lines.some(line => line.reservationStart || line.reservationEnd),
);

// Legacy or non-atomic shapes can still identify retained receipts, not prove
// that a checkout never ran or authorize a post-admission write cancellation.
export const cancelReceiptsSchema = receiptStatusRequest.omit({ siteId: true, clientMutationId: true })
  .refine(p => !!p.registerSessionId && !!p.payments.length);

export const cancellationRecoverySchema = posOperationRecoverySchema.refine(p => {
  if (p.state === "completed") return !!p.result && !("error" in p.result) &&
    p.orderId === p.result.orderId && p.saleId === p.result.saleId;
  if (p.result || (p.state === "rejected" && p.saleId != null)) return false;
  return p.state !== "payment_recorded" || (!!p.orderId && !!p.saleId);
});