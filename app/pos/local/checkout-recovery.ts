import { fetchPosCheckoutStatus } from "../checkout-status-client";
import { receiptStatusRequest } from "../checkout-status-input";
import { getPosDb } from "./db";
import { requirePosPermission, isPosPermissionCurrent } from "./location-permission-state";
import { updateOutboxRow, mapLocalId } from "./outbox";
import type { PosOutboxRow } from "./types";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";
import { assertPosRemotePermission, requirePosRemotePermission } from "./remote-permission";

export async function applyPosCheckoutRecovery(row: PosOutboxRow, recovery: PosCheckoutRecovery): Promise<void> {
  const permission = requirePosPermission(row.siteId);
  if (row.payload.kind !== "checkout" || row.payload.data.userId !== permission.userId) throw new Error("POS account changed");
  if (recovery.state === "completed" && recovery.result?.success === true) {
    const result = recovery.result;
    const db = getPosDb();
    await db.transaction("rw", [db.outbox, db.idMaps], async () => {
      const current = await db.outbox.get(row.id);
      if (!current || current.siteId !== row.siteId || current.clientMutationId !== row.clientMutationId ||
        current.payload.kind !== "checkout" || current.payload.data.userId !== permission.userId ||
        current.payload.data.siteId !== row.siteId || current.payload.data.clientMutationId !== row.clientMutationId ||
        current.recoveryState === "rejected" || !result.orderId || !result.saleId ||
        [current.resultSaleId, current.recoverySaleId, recovery.saleId].some(id => id && id !== result.saleId) ||
        [current.resultOrderId, current.recoveryOrderId, current.payload.data.existingOrderId, recovery.orderId]
          .some(id => id && !id.startsWith("local_") && id !== result.orderId)) {
        throw new Error("Checkout references do not match. Keep the original payment for review.");
      }
      if (current.status === "synced") return;
      const localId = current.payload.data.existingOrderId;
      if (localId?.startsWith("local_")) {
        const previous = await db.idMaps.get(localId);
        if (previous && (previous.siteId !== row.siteId || previous.kind !== "order" || previous.serverId !== result.orderId)) {
          throw new Error("The saved order link has changed.");
        }
        await mapLocalId({ siteId: row.siteId, kind: "order", localId, serverId: result.orderId });
      }
      if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
      await updateOutboxRow(row.id, { status: "synced", lastError: null, recoveryState: undefined, checkoutObservation: undefined,
        recoveryMessage: recovery.message, recoveryOrderId: result.orderId, recoverySaleId: result.saleId,
        resultOrderId: result.orderId, resultSaleId: result.saleId, resultOrderNumber: result.orderNumber,
        resultKitchenDelta: result.kitchenDelta, resultFulfillment: result.fulfillment,
        inventoryReviewRequired: result.inventoryReviewRequired === true,
      });
    });
    return;
  }
  if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
  const recoveryState = recovery.state === "rejected" || recovery.state === "payment_recorded"
    ? recovery.state : "review_required";
  const db = getPosDb();
  await db.transaction("rw", db.outbox, async () => {
    const current = await db.outbox.get(row.id);
    // A late status read cannot overwrite a newer confirmed checkout result.
    if (!current || current.status === "synced") {
      if (recoveryState === "rejected") throw new Error("Checkout changed. Refresh the queue before continuing.");
      return;
    }
    if (current.siteId !== row.siteId || current.clientMutationId !== row.clientMutationId ||
      current.payload.kind !== "checkout" || current.payload.data.siteId !== row.siteId ||
      current.payload.data.clientMutationId !== row.clientMutationId || current.payload.data.userId !== permission.userId) {
      throw new Error("Checkout identity changed. Refresh the queue before continuing.");
    }
    const knownOrderIds = [current.payload.data.existingOrderId, current.recoveryOrderId, current.resultOrderId];
    if (recoveryState === "rejected" && (current.recoveryState === "payment_recorded" || current.resultSaleId ||
      current.recoverySaleId || recovery.saleId || recovery.result || knownOrderIds.some(id => id && !id.startsWith("local_") && id !== recovery.orderId))) {
      throw new Error("Payment evidence changed. Keep the original attempt for review; do not collect again.");
    }
    // Rejection/cancellation is terminal server evidence. An older status read
    // that observed processing must not restore an unresolved payment fence.
    if (current.recoveryState === "rejected" && recoveryState !== "rejected") return;
    if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
    // Confirmed immutable receipt evidence remains valid if a subsequent read
    // catches a transient/in-flight state. Never undo safe order isolation.
    const state = current.recoveryState === "payment_recorded" && recoveryState === "review_required"
      ? "payment_recorded" : recoveryState;
    await updateOutboxRow(row.id, { status: "failed", recoveryState: state,
      ...(state === "rejected" && recovery.orderCancelled === true && { orderCancelled: true as const }),
      checkoutObservation: state !== "review_required" ? undefined : recovery.state === "not_found" || recovery.state === "processing"
        ? recovery.state : "review_required",
      recoveryMessage: state !== recoveryState ? current.recoveryMessage : recovery.message,
      recoveryOrderId: recovery.orderId || current.recoveryOrderId,
      recoverySaleId: recovery.saleId || current.recoverySaleId,
    });
  });
}

/** Read-only reconciliation request; never calls checkout or changes the queued payload. */
export async function reconcilePosCheckout(siteId: string, rowId: string): Promise<PosCheckoutRecovery> {
  const permission = requirePosRemotePermission(siteId);
  const row = await getPosDb().outbox.get(rowId);
  if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
  if (!row || row.siteId !== siteId || row.kind !== "checkout" || row.payload.kind !== "checkout" ||
    row.payload.data.siteId !== siteId || row.payload.data.clientMutationId !== row.clientMutationId || row.payload.data.userId !== permission.userId) {
    throw new Error("Checkout recovery is unavailable for this operation.");
  }
  if (row.status === "synced") throw new Error("This checkout is already synchronized.");
  const data = row.payload.data;
  assertPosRemotePermission(permission);
  const request = {
    siteId, clientMutationId: row.clientMutationId,
    existingOrderId: data.existingOrderId?.startsWith("local_") ? undefined : data.existingOrderId ?? undefined,
    registerSessionId: data.registerSessionId ?? undefined,
    payments: Array.isArray(data.payments) ? data.payments.map(p => ({ paymentId: p?.paymentId, method: p?.method,
      amount: p?.amount, tendered: p?.tendered ?? undefined, change: p?.change ?? undefined })) : data.payments ?? [],
  };
  // Do not send malformed legacy receipt details or silently drop just the bad
  // entries. Only the server-owned attempt (never missing receipts) can settle it.
  const legacyTender = !request.payments?.length && !!data.paymentMethod;
  const result = await fetchPosCheckoutStatus(!legacyTender && receiptStatusRequest.safeParse(request).success ? request : {
    siteId, clientMutationId: row.clientMutationId, admissionOnly: true,
  });
  if (!isPosPermissionCurrent(permission)) throw new Error("POS access changed");
  if (result.error || !result.data) throw new Error(result.error || "Unable to verify checkout.");
  await applyPosCheckoutRecovery(row, result.data);
  // Counting unrelated entries is not part of the verified outcome. A slow
  // badge refresh must not turn a persisted rejection into a payment timeout.
  void import("./sync-engine").then(engine => engine.refreshPosSyncCounts(siteId)).catch(() => {});
  return result.data;
}