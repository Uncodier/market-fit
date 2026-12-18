import type { PosOrderSnapshot } from "../order-snapshot";
import { fetchPosOrder } from "../operation-client";
import { getPosDb } from "./db";
import { readPosLocalWithDeadline } from "./read-deadline";
import type { PosOutboxRow } from "./types";

export type ReviewSnapshot = { row: PosOutboxRow | null; order: PosOrderSnapshot | null; error: string | null };

/** An original queue entry owns the lookup identity. A mapping is a read hint only;
 * never dispatch the creator, adopt a stale order prop, or infer a payment from it. */
export async function readReview(siteId: string, rowId?: string, orderId?: string,
  isCurrent = () => true, onLocalRow?: (row: PosOutboxRow) => void): Promise<ReviewSnapshot> {
  const row = rowId ? await readPosLocalWithDeadline(() => getPosDb().outbox.get(rowId)) : null;
  const empty = { row: null, order: null, error: null };
  if (!isCurrent()) return empty;
  if (rowId && (!row || row.id !== rowId || row.siteId !== siteId || row.payload.data.siteId !== siteId ||
    row.kind !== row.payload.kind || row.clientMutationId !== row.payload.data.clientMutationId ||
    (row.payload.kind !== "checkout" && row.payload.kind !== "update_order_notes"))) throw new Error("Attempt unavailable");
  const local = { row: row ?? null, order: null, error: null };
  if (row) onLocalRow?.(row);
  const originalId = row?.payload.kind === "checkout" ? row.payload.data.existingOrderId
    : row?.payload.kind === "update_order_notes" ? row.payload.data.orderId : orderId;
  let id = [row?.recoveryOrderId, row?.resultOrderId, originalId].find(value => value && !value.startsWith("local_"));
  try {
    if (!id && originalId?.startsWith("local_")) {
      const map = await readPosLocalWithDeadline(() => getPosDb().idMaps.get(originalId));
      if (!isCurrent()) return empty;
      if (map?.kind === "order" && map.siteId === siteId && map.localId === originalId && !map.serverId.startsWith("local_")) id = map.serverId;
    }
    if (!id) return local;
    const result = await fetchPosOrder(siteId, id);
    const order = result.data;
    if (result.error || !order) return { ...local, error: result.error || "Unable to load POS order." };
    if (order.id !== id || order.site_id !== siteId) return { ...local, error: "This order is not available for this review." };
    return { ...local, order };
  } catch {
    return { ...local, error: "Unable to load POS order. Try refreshing the order." };
  }
}