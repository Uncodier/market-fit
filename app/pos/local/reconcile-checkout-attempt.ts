import { originalCheckoutEvidence } from "./cancel-checkout";
import { cancellationRecoverySchema } from "../checkout-cancel-evidence";
import { applyPosCheckoutRecovery } from "./checkout-recovery";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";
import type { PosPermissionLease } from "./location-permission-state";
import { assertPosRemotePermission } from "./remote-permission";
import type { PosOutboxRow } from "./types";

/** No new receipt IDs, no cash-recovery consent and no order cancellation. The
 * original claim lock makes another cycle safe even after a lost RPC response. */
export async function repairCheckoutAttempt(row: PosOutboxRow, permission: PosPermissionLease): Promise<PosCheckoutRecovery | null> {
  if (row.kind !== "checkout" || row.payload.kind !== "checkout" || row.siteId !== permission.siteId || row.payload.data.siteId !== row.siteId ||
    row.payload.data.clientMutationId !== row.clientMutationId || row.payload.data.userId !== permission.userId ||
    !["owner", "admin", "collaborator"].includes(permission.role)) return null;
  const { snapshot } = await originalCheckoutEvidence(row);
  if (!snapshot || !snapshot.success) return null;
  assertPosRemotePermission(permission);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("/api/pos/checkout-reconcile", {
      method: "POST", mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(snapshot.data), signal: controller.signal,
    });
    if (!response.ok) throw new Error("Reconciliation not confirmed");
    const body = await response.json();
    const result = cancellationRecoverySchema.parse(body.data);
    assertPosRemotePermission(permission);
    if (body.error !== undefined || (result.state === "rejected" && !result.orderId) ||
      (snapshot.data.existingOrderId && (result.state === "completed" || result.state === "rejected") &&
        result.orderId !== snapshot.data.existingOrderId)) throw new Error("Invalid checkout evidence");
    if (result.state === "completed" || result.state === "rejected") await applyPosCheckoutRecovery(row, result);
    return result;
  } finally { clearTimeout(timer); }
}