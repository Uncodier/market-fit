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

export function needsSyncAttention(row: PosOutboxRow) {
  return isActiveSyncFailure(row) && !isClearedSyncFailure(row);
}