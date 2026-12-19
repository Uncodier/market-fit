import { v5 as uuidv5 } from "uuid";
import type { PosOutboxRow } from "./local/types";

/** One server admission key per rejected draft, independent of tab, tender and basket edits. */
export function draftReplacementId(siteId: string, userId: string, original: string) {
  return uuidv5(JSON.stringify(["pos-replacement", siteId, userId, original]), uuidv5.URL);
}

export function availableDraftReplacement(rows: PosOutboxRow[], siteId: string, userId: string, original: string) {
  const row = rows.find(candidate => candidate.clientMutationId === original);
  if (!original || !row || row.orderCancelled || row.siteId !== siteId || row.status !== "failed" || row.recoveryState !== "rejected" ||
    row.kind !== "checkout" || row.payload.kind !== "checkout" || row.resultOrderId || row.recoveryOrderId ||
    row.resultSaleId || row.recoverySaleId) return;
  const data = row.payload.data;
  if (data.siteId !== siteId || data.userId !== userId || data.source !== "pos" || data.clientMutationId !== original ||
    data.existingOrderId || data.expectedOrderVersion || data.existingReservationId || !data.lines?.length) return;
  const id = draftReplacementId(siteId, userId, original);
  const local = `local_${original}`;
  // Include synced receipts and dependent local orders, not just the visible failure queue.
  for (const other of rows) {
    if (other === row) continue;
    if (other.clientMutationId === original || other.clientMutationId === id || other.checkoutCartSessionId === `new:${id}` ||
      other.resultOrderId === local || other.recoveryOrderId === local) return;
    if (other.payload.kind !== "checkout") continue;
    if (other.payload.data.existingOrderId === local || (row.checkoutCartSessionId &&
      other.checkoutCartSessionId === row.checkoutCartSessionId && other.recoveryState !== "rejected")) return;
  }
  return row;
}