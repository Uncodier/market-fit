import { reportPosSyncError } from "@/app/pos/actions/report-sync-error";
import sha256 from "crypto-js/sha256";
import type { PosSyncErrorReport } from "@/app/pos/sync-error-report";
import type { PosOutboxRow } from "./types";
import { isClearedSyncFailure, isRecoveringCheckout, needsSyncAttention } from "./reported-sync-failure";

type SyncError = { error: string; stage?: PosSyncErrorReport["stage"]; reporting: boolean; reported: boolean };
const errorsBySite = new Map<string, Map<string, SyncError>>();
const RECEIPTS = "pos-sync-receipts:v1";
const MAX_RECEIPTS = 200;

// Keep only opaque fingerprints. Neither an email nor this cache acknowledges an operator alert.
function receipts() {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(RECEIPTS) ?? "[]");
    if (Array.isArray(entries)) return new Map<string, string>(entries.slice(-MAX_RECEIPTS).filter(entry =>
      Array.isArray(entry) && entry.length === 2 && entry.every(value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))));
  } catch { /* Storage may itself be the failing operation. */ }
  return new Map<string, string>();
}

function updateReceipt(siteId: string, key: string, fingerprint?: string) {
  try {
    // Successful syncs are the hot path. Avoid hashing or decoding an empty ledger.
    if (!fingerprint && !localStorage.getItem(RECEIPTS)) return;
    const saved = receipts();
    const slot = receiptSlot(siteId, key);
    if (!saved.delete(slot) && !fingerprint) return;
    if (fingerprint) saved.set(slot, fingerprint);
    if (saved.size) localStorage.setItem(RECEIPTS, JSON.stringify(Array.from(saved).slice(-MAX_RECEIPTS)));
    else localStorage.removeItem(RECEIPTS);
  } catch { /* In-memory suppression and server receipts still apply. */ }
}

function receiptSlot(siteId: string, key: string) {
  return sha256(JSON.stringify([siteId.toLowerCase(), key])).toString();
}

function siteErrors(siteId: string) {
  let errors = errorsBySite.get(siteId);
  if (!errors) {
    errors = new Map();
    errorsBySite.set(siteId, errors);
  }
  return errors;
}

export function getPosSyncError(siteId: string): string | null {
  const errors = Array.from(siteErrors(siteId).values());
  return errors[errors.length - 1]?.error ?? null;
}

export function clearPosSyncError(siteId: string, key: string) {
  siteErrors(siteId).delete(key);
  // A successful read after a reload also retires the previous incident.
  updateReceipt(siteId, key);
}

export function clearAllPosSyncErrors() {
  errorsBySite.clear();
}

export function recordPosSyncError(key: string, report: PosSyncErrorReport) {
  const errors = siteErrors(report.siteId);
  let state = errors.get(key);
  if (!state || state.error !== report.error || state.stage !== report.stage) {
    state = { error: report.error, stage: report.stage, reporting: false, reported: false };
    errors.delete(key);
    errors.set(key, state);
  }
  if (state.reporting || state.reported) return;
  const slot = receiptSlot(report.siteId, key);
  const error = report.error.trim().slice(0, 2000) || "Sync failed";
  const fingerprint = sha256(JSON.stringify([report.operation, report.clientMutationId, report.stage, error])).toString();
  if (receipts().get(slot) === fingerprint) {
    state.reported = true;
    return;
  }

  state.reporting = true;
  const current = state;
  // Diagnostics must never delay checkout or turn a recovered operation into a failure.
  void reportPosSyncError({ ...report, error }).then((result) => {
    if (errorsBySite.get(report.siteId) !== errors || errors.get(key) !== current || !("ok" in result) || result.ok !== true) return;
    current.reported = true;
    updateReceipt(report.siteId, key, fingerprint);
  }).catch(() => {
    // Retry reporting on a subsequent failed sync attempt, not in a tight loop.
  }).finally(() => {
    current.reporting = false;
  });
}

export function reconcilePosOutboxErrors(siteId: string, rows: PosOutboxRow[]) {
  const errors = siteErrors(siteId);
  const failed = rows.filter(needsSyncAttention);
  const openKeys = new Set(rows.filter((row) => row.status !== "synced" && row.recoveryState !== "rejected" &&
    !isClearedSyncFailure(row) && !isRecoveringCheckout(row)).map((row) => `outbox:${row.id}`));
  for (const key of errors.keys()) {
    if (key.startsWith("outbox:") && !openKeys.has(key)) errors.delete(key);
  }
  for (const row of failed) {
    const key = `outbox:${row.id}`;
    if (!errors.has(key)) {
      errors.set(key, { error: row.lastError || "Sync failed", reporting: false, reported: false });
    }
  }
}