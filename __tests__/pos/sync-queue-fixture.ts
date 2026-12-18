import type { PosOutboxRow } from "@/app/pos/local/types";

export const payments = [
  { paymentId: "receipt-cash", method: "cash", amount: 12.25, tendered: 15, change: 2.75 },
  { paymentId: "receipt-card", method: "card", amount: 7.5 },
];
export function checkoutRow(patch: Partial<PosOutboxRow> = {}): PosOutboxRow {
  const siteId = patch.siteId ?? "site-a", clientMutationId = patch.clientMutationId ?? "mutation-a";
  return {
    id: "attempt-a", siteId, kind: "checkout", clientMutationId,
    payload: { kind: "checkout", data: {
      siteId, userId: "cashier", clientMutationId, fulfillment: "pickup", source: "pos", intent: "pay", lines: [], payments,
      existingOrderId: "existing-order", registerSessionId: "register-a",
    } },
    status: "failed", attempts: 3, lastError: "Checkout response was lost",
    createdAt: "2026-09-30T10:00:00Z", updatedAt: "2026-09-30T10:01:00Z", ...patch,
  };
}