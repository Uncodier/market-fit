import type { PosOutboxRow } from "./types";

export function isActiveSyncFailure(row: PosOutboxRow): boolean {
  return row.status === "failed" && row.recoveryState !== "rejected";
}

export function isReportedSyncFailure(row: PosOutboxRow): boolean {
  return isActiveSyncFailure(row) && !!row.supportReport &&
    row.supportReport.error === (row.lastError ?? null) &&
    row.supportReport.recoveryState === (row.recoveryState ?? null);
}