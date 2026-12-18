import { getPosDb } from "./db";
import { applyPosCheckoutRecovery } from "./checkout-recovery";
import { requirePosRemotePermission, assertPosRemotePermission } from "./remote-permission";
import { isPosPermissionCurrent } from "./location-permission-state";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";
import { cancelPrecommitCheckoutSchema } from "../checkout-cancel-evidence";

const unconfirmed = "Cancellation could not be confirmed. Keep this operation and check payment status before trying again.";

/** Cancel admission, never delete a payment or infer cancellation from a timeout. */
export async function cancelPosCheckout(siteId: string, rowId: string, reason: string): Promise<PosCheckoutRecovery> {
  const permission = requirePosRemotePermission(siteId);
  const row = await getPosDb().outbox.get(rowId);
  assertPosRemotePermission(permission);
  if (!row || row.siteId !== siteId || row.kind !== "checkout" || row.payload.kind !== "checkout" ||
    row.payload.data.siteId !== siteId || row.payload.data.clientMutationId !== row.clientMutationId ||
    row.payload.data.userId !== permission.userId || row.status === "synced" ||
    row.recoveryState === "payment_recorded" || row.resultSaleId || row.recoverySaleId) {
    throw new Error("This operation is not available for cancellation.");
  }
  if (!reason.trim() || reason.trim().length > 500) throw new Error("Enter a cancellation reason (up to 500 characters).");
  // Reproduce the authorized operation's JSON, never substitute the active cart
  // or use a local dependency as the fingerprint of a server order/customer.
  const { localLeadId, ...original } = row.payload.data;
  const precommit = !localLeadId && cancelPrecommitCheckoutSchema.safeParse(original);
  const response = await fetch("/api/pos/checkout-cancel", {
    method: "POST", credentials: "same-origin", mode: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteId, clientMutationId: row.clientMutationId, reason: reason.trim(),
      ...(precommit && precommit.success ? { originalCheckout: precommit.data } : {}),
    }),
  }).catch(() => { throw new Error(unconfirmed); });
  const body: { data?: PosCheckoutRecovery; cancellationState?: string } | null = await response.json().catch(() => null);
  if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
  if (!response.ok || body?.data?.state !== "rejected" || body.data.saleId != null || typeof body.data.message !== "string") {
    if (response.status === 409 && body?.cancellationState === "not_found") {
      throw new Error("Cancellation was not confirmed: the server has no admission record for this attempt. Keep the queue entry and ask a manager to reconcile its mutation and payment IDs. Do not collect again.");
    }
    if (response.status === 409 && ["writes_started", "review_required", "completed"].includes(body?.cancellationState ?? "")) {
      throw new Error("Cancellation was not confirmed: this attempt has started checkout writes or already completed. The order may exist even if its link is missing. Keep it for reconciliation; do not create a replacement payment.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("Cancellation was not confirmed. Verify POS access with the original cashier account and review the original attempt.");
    }
    throw new Error(response.status === 409
      ? "Cancellation is not safe: the operation is unknown, has started writes, or already has a payment. Check payment status; do not collect again."
      : unconfirmed);
  }
  await applyPosCheckoutRecovery(row, body.data);
  // Durable rejection is the result. An unrelated queue-count read must not
  // turn it into a timeout or prompt another cancellation.
  void import("./sync-engine").then(({ refreshPosSyncCounts }) => refreshPosSyncCounts(siteId))
    .catch(() => { /* The next ordinary sync refreshes the badge. */ });
  return body.data;
}