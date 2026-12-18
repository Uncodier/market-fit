import { sendManualSupportReport } from "../manual-support-report-client";
import type { Transaction } from "dexie";
import { buildSupportOrderContext, supportEvidence } from "../support-order-context";
import { getPosDb } from "./db";
import { isPosPermissionCurrent } from "./location-permission-state";
import { readPosLocalWithDeadline } from "./read-deadline";
import { assertPosRemotePermission, requirePosRemotePermission } from "./remote-permission";
import { isActiveSyncFailure, isReportedSyncFailure } from "./reported-sync-failure";
import type { PosOutboxRow } from "./types";

type ReportOutcome = "reported" | "changed" | "not_cleared";
const pendingReports = new Map<string, Promise<ReportOutcome>>();

/** This deadline covers only a local acknowledgment. Never cancel or replace an outbox operation. */
async function markAcceptedReport(
  write: (remember: (tx: Transaction) => void) => Promise<ReportOutcome>,
): Promise<ReportOutcome> {
  let tx: Transaction | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  try {
    return await Promise.race([
      write(active => { tx = active; if (expired) active.abort(); }),
      new Promise<ReportOutcome>(resolve => {
        timer = setTimeout(() => {
          expired = true;
          resolve("not_cleared");
          try { tx?.abort(); } catch { /* Already committed or aborted. */ }
        }, 8_000);
      }),
    ]);
  } catch { return "not_cleared"; }
  finally { clearTimeout(timer); }
}

/** Only the reporting action's operator-facing errors, not transport or storage exceptions. */
export class PosSupportReportError extends Error {}

export async function reportOutboxToSupport(siteId: string, rowId: string): Promise<ReportOutcome> {
  const permission = requirePosRemotePermission(siteId);
  const key = JSON.stringify([siteId, permission.generation, rowId]);
  const pending = pendingReports.get(key);
  if (pending) return pending;

  const work = (async (): Promise<ReportOutcome> => {
    const db = getPosDb();
    const row = await readPosLocalWithDeadline(() => db.outbox.get(rowId));
    assertPosRemotePermission(permission);
    const ownsRow = (candidate?: PosOutboxRow): candidate is PosOutboxRow =>
      !!candidate && candidate.siteId === siteId && candidate.kind === candidate.payload.kind && candidate.payload.data.siteId === siteId &&
      candidate.payload.data.clientMutationId === candidate.clientMutationId &&
      (candidate.payload.kind !== "checkout" || candidate.payload.data.userId === permission.userId);
    if (!ownsRow(row) || !isActiveSyncFailure(row)) return "changed";
    if (isReportedSyncFailure(row)) return "reported";

    const supportReport = { error: row.lastError ?? null, recoveryState: row.recoveryState ?? null };
    const orderContext = buildSupportOrderContext(row);
    const result = await sendManualSupportReport({
      source: "manual", siteId, operation: row.kind,
      error: row.lastError?.trim().slice(0, 2000) || "Sync failed",
      clientMutationId: row.clientMutationId, attempts: row.attempts,
      orderContext,
    });
    if ("error" in result) throw new PosSupportReportError(result.error);
    if (result.ok !== true) throw new PosSupportReportError("No confirmation was received.");
    if (!isPosPermissionCurrent(permission)) return "changed";

    return markAcceptedReport(remember => db.transaction("rw", db.outbox, async tx => {
      remember(tx);
      const current = await db.outbox.get(rowId);
      if (!isPosPermissionCurrent(permission) || !ownsRow(current) || !isActiveSyncFailure(current) ||
        current.kind !== row.kind || current.clientMutationId !== row.clientMutationId ||
        (current.lastError ?? null) !== supportReport.error ||
        (current.recoveryState ?? null) !== supportReport.recoveryState ||
        JSON.stringify(supportEvidence(buildSupportOrderContext(current))) !== JSON.stringify(supportEvidence(orderContext))) return "changed";
      // Do not touch updatedAt, attempts, recovery evidence, payload or status.
      const saved = await db.outbox.update(rowId, { supportReport });
      return saved === 1 ? "reported" : "changed";
    }));
  })();
  pendingReports.set(key, work);
  try { return await work; }
  finally { pendingReports.delete(key); }
}