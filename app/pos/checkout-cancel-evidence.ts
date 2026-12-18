import { posOperationCheckoutSchema } from "./operation-schemas";

// This subset uses the atomic existing-order payment commit. Contact capture,
// local dependency substitution and reservation preparation are not covered.
// The shape alone is NOT evidence: its digest must match the server admission.
export const cancelPrecommitCheckoutSchema = posOperationCheckoutSchema.refine(p =>
  !!p.posOperationIdentity && !!p.existingOrderId && !!p.expectedOrderVersion &&
  !!p.registerSessionId && !!p.payments?.length && (p.intent === "pay" || p.intent === "complete") &&
  !p.recoverReceivedCash && !p.existingReservationId && !(p.customerName && p.customerEmail && !p.leadId) &&
  !p.lines.some(line => line.reservationStart || line.reservationEnd),
);