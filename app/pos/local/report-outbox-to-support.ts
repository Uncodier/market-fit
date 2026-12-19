import { sendManualSupportReport } from "../manual-support-report-client";
import type { Transaction } from "dexie";
import { buildSupportOrderContext, supportEvidence } from "../support-order-context";
import { getPosDb } from "./db";
import { isPosPermissionCurrent } from "./location-permission-state";
import { readPosLocalWithDeadline } from "./read-deadline";
import { assertPosRemotePermission, requirePosRemotePermission } from "./remote-permission";
import { isActiveSyncFailure, isReportedSyncFailure } from "./reported-sync-failure";
import type { PosOutboxRow } from "./types";

type ReportOutcome = "reported" | "cleared" | "changed" | "not_cleared";
const pendingReports = new Map<string, Promise<ReportOutcome>>();

/** This deadline covers only a local acknowledgment. Never cancel or replace an outbox operation. */
async function saveAlertDisposition(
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
    // A transport or provider failure must never be described as a delivered
    // report, nor should it force the cashier to keep the same device alert.
    const sent = !("error" in result) && result.ok === true;
    if (!isPosPermissionCurrent(permission)) return "changed";

    const outcome = await saveAlertDisposition(remember => db.transaction("rw", db.outbox, async tx => {
      remember(tx);
      const current = await db.outbox.get(rowId);
      if (!isPosPermissionCurrent(permission) || !ownsRow(current) || !isActiveSyncFailure(current) ||
        current.kind !== row.kind || current.clientMutationId !== row.clientMutationId ||
        (current.lastError ?? null) !== supportReport.error ||
        (current.recoveryState ?? null) !== supportReport.recoveryState ||
        JSON.stringify(supportEvidence(buildSupportOrderContext(current))) !== JSON.stringify(supportEvidence(orderContext))) return "changed";
      // Do not touch updatedAt, attempts, recovery evidence, payload or status.
      if (isReportedSyncFailure(current)) return "reported";
      const saved = await db.outbox.update(rowId, sent ? { supportReport } : { clearedAlert: supportReport });
      return saved === 1 ? sent ? "reported" : "cleared" : "changed";
    }));
    if (outcome === "not_cleared" && !sent) throw new PosSupportReportError("Could not save the alert change on this device.");
    return outcome;
  })();
  pendingReports.set(key, work);
  try { return await work; }
  finally { pendingReports.delete(key); }
}