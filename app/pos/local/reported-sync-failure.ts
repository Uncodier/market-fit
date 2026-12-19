import type { PosOutboxRow } from "./types";

export function isActiveSyncFailure(row: PosOutboxRow): boolean {
  return row.status === "failed" && row.recoveryState !== "rejected";
}

export function isReportedSyncFailure(row: PosOutboxRow): boolean {
  return isActiveSyncFailure(row) && !!row.supportReport &&
    row.supportReport.error === (row.lastError ?? null) &&
    row.supportReport.recoveryState === (row.recoveryState ?? null);
}

export function isClearedSyncFailure(row: PosOutboxRow): boolean {
  return isReportedSyncFailure(row) || (isActiveSyncFailure(row) && !!row.clearedAlert &&
    row.clearedAlert.error === (row.lastError ?? null) && row.clearedAlert.recoveryState === (row.recoveryState ?? null));
}

/** Presentation only: never use a retry count to authorize a payment. */
export function isRecoveringCheckout(row: PosOutboxRow) {
  if (!isActiveSyncFailure(row) || row.payload.kind !== "checkout" || isClearedSyncFailure(row) ||
    row.recoveryState === "payment_recorded" || row.resultSaleId || row.recoverySaleId ||
    row.lastError === "POS account changed" || row.lastError === "POS site changed") return false;
  // The worker persists a retry deadline only for validated device identities.
  if (!row.checkoutRetryAfter || (row.checkoutRecoveryChecks ?? 0) >= 5) return false;
  return row.checkoutObservation !== "review_required" &&
    (row.recoveryState !== "review_required" || !!row.checkoutObservation || !row.lastError);
}

export function needsSyncAttention(row: PosOutboxRow) {
  return isActiveSyncFailure(row) && !isClearedSyncFailure(row) && !isRecoveringCheckout(row);
}