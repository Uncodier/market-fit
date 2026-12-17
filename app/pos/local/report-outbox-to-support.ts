import { reportPosSyncError } from "../actions/report-sync-error";
import { buildSupportOrderContext } from "../support-order-context";
import { getPosDb } from "./db";
import { isPosPermissionCurrent } from "./location-permission-state";
import { assertPosRemotePermission, requirePosRemotePermission } from "./remote-permission";
import { isActiveSyncFailure, isReportedSyncFailure } from "./reported-sync-failure";
import type { PosOutboxRow } from "./types";

type ReportOutcome = "reported" | "changed";
const pendingReports = new Map<string, Promise<ReportOutcome>>();

/** Only the reporting action's operator-facing errors, not transport or storage exceptions. */
export class PosSupportReportError extends Error {}

export async function reportOutboxToSupport(siteId: string, rowId: string): Promise<ReportOutcome> {
  const permission = requirePosRemotePermission(siteId);
  const key = JSON.stringify([siteId, permission.generation, rowId]);
  const pending = pendingReports.get(key);
  if (pending) return pending;

  const work = (async (): Promise<ReportOutcome> => {
    const db = getPosDb();
    const row = await db.outbox.get(rowId);
    assertPosRemotePermission(permission);
    const ownsRow = (candidate?: PosOutboxRow): candidate is PosOutboxRow =>
      !!candidate && candidate.siteId === siteId && candidate.payload.data.siteId === siteId &&
      (candidate.payload.kind !== "checkout" || candidate.payload.data.userId === permission.userId);
    if (!ownsRow(row) || !isActiveSyncFailure(row)) return "changed";
    if (isReportedSyncFailure(row)) return "reported";

    const supportReport = { error: row.lastError ?? null, recoveryState: row.recoveryState ?? null };
    const result = await reportPosSyncError({
      source: "manual", siteId, operation: row.kind,
      error: row.lastError?.trim().slice(0, 2000) || "Sync failed",
      clientMutationId: row.clientMutationId, attempts: row.attempts,
      orderContext: buildSupportOrderContext(row),
    });
    if ("error" in result) throw new PosSupportReportError(result.error);
    if (!isPosPermissionCurrent(permission)) return "changed";

    return db.transaction("rw", db.outbox, async () => {
      const current = await db.outbox.get(rowId);
      if (!isPosPermissionCurrent(permission) || !ownsRow(current) || !isActiveSyncFailure(current) ||
        current.clientMutationId !== row.clientMutationId ||
        (current.lastError ?? null) !== supportReport.error ||
        (current.recoveryState ?? null) !== supportReport.recoveryState) return "changed";
      // Do not touch updatedAt, attempts, recovery evidence, payload or status.
      await db.outbox.update(rowId, { supportReport });
      return "reported";
    });
  })();
  pendingReports.set(key, work);
  try { return await work; }
  finally { pendingReports.delete(key); }
}