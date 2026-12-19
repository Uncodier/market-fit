import { getPosDb } from "./db";
import { applyPosCheckoutRecovery } from "./checkout-recovery";
import { requirePosRemotePermission, assertPosRemotePermission } from "./remote-permission";
import { isPosPermissionCurrent } from "./location-permission-state";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";
import type { PosOutboxRow } from "./types";
import { cancelOriginalCheckoutSchema, cancelReceiptsSchema, cancellationRecoverySchema } from "../checkout-cancel-evidence";

const unconfirmed = "Cancellation could not be confirmed. Keep this operation and check payment status before trying again.";

async function mappedDependency(siteId: string, localId: string, kind: "lead" | "order") {
  if (!localId.startsWith("local_")) return;
  const link = await getPosDb().idMaps.get(localId);
  return link?.siteId === siteId && link.localId === localId && link.kind === kind ? link.serverId : undefined;
}

export async function originalCheckoutEvidence(row: PosOutboxRow) {
  if (row.payload.kind !== "checkout") throw new Error("Original checkout unavailable.");
  const { siteId } = row;
  // Match the original dispatch without creating dependencies or replaying the cart.
  const { localLeadId, ...original } = row.payload.data;
  const localOrder = original.existingOrderId?.startsWith("local_") ? original.existingOrderId : undefined;
  const [lead, order] = await Promise.all([
    localLeadId ? mappedDependency(siteId, localLeadId, "lead") : undefined,
    localOrder ? mappedDependency(siteId, localOrder, "order") : undefined,
  ]);
  const serverOrder = order || (!localOrder && original.existingOrderId);
  if (serverOrder && [row.resultOrderId, row.recoveryOrderId].some(id => id && !id.startsWith("local_") && id !== serverOrder)) {
    throw new Error("Order references changed. Keep this attempt for review and do not collect again.");
  }
  if (order) original.existingOrderId = order;
  if (lead) original.leadId = lead;
  const snapshot = (!localLeadId || lead) && (!localOrder || order) && cancelOriginalCheckoutSchema.safeParse(original);
  return { original, snapshot };
}

/** Replacement and Clear payment close admission only. Order cancellation requires separate consent. */
export async function cancelPosCheckout(siteId: string, rowId: string, reason: string, cancelOrder = false): Promise<PosCheckoutRecovery> {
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
  const { original, snapshot } = await originalCheckoutEvidence(row);
  assertPosRemotePermission(permission);
  if (cancelOrder && (!snapshot || !snapshot.success)) {
    throw new Error("Cannot verify the original order. Review the order and register receipts with a manager before cancelling.");
  }
  const receipts = cancelReceiptsSchema.safeParse({
    existingOrderId: original.existingOrderId?.startsWith("local_") ? undefined : original.existingOrderId,
    registerSessionId: original.registerSessionId, payments: original.payments,
  });
  const response = await fetch("/api/pos/checkout-cancel", {
    method: "POST", credentials: "same-origin", mode: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteId, clientMutationId: row.clientMutationId, reason: reason.trim(),
      ...(cancelOrder && { cancelOrder: true }),
      ...(snapshot && snapshot.success ? { originalCheckout: snapshot.data } : receipts.success ? { receipts: receipts.data } : {}),
    }),
  }).catch(() => { throw new Error(unconfirmed); });
  const body = await response.json().catch(() => null);
  if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
  const outcome = cancellationRecoverySchema.safeParse(body?.data);
  if (!response.ok || !outcome.success || body.error !== undefined) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("Cancellation was not confirmed. Verify POS access with the original cashier account and review the original attempt.");
    }
    throw new Error(unconfirmed);
  }
  const recovery = outcome.data;
  if (recovery.state === "rejected" && (recovery.orderCancelled === true) !== cancelOrder) throw new Error(unconfirmed);
  if (["completed", "rejected", "payment_recorded"].includes(recovery.state) &&
    [original.existingOrderId, row.recoveryOrderId, row.resultOrderId].some(id => id && !id.startsWith("local_") && id !== recovery.orderId)) {
    throw new Error("Order references changed. Keep this attempt for review and do not collect again.");
  }
  await applyPosCheckoutRecovery(row, recovery);
  // An unrelated queue-count read must not hide a durable outcome.
  void import("./sync-engine").then(({ refreshPosSyncCounts }) => refreshPosSyncCounts(siteId))
    .catch(() => { /* The next ordinary sync refreshes the badge. */ });
  return recovery;
}