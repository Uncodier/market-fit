import { PosSupportReportError, reportOutboxToSupport } from "../local/report-outbox-to-support";
import { PosRemoteAccessUnavailableError } from "../local/remote-permission";
import { refreshPosSyncCounts } from "../local/sync-engine";

export function reportMessage(outcome: Awaited<ReturnType<typeof reportOutboxToSupport>>) {
  switch (outcome) {
    case "reported": return "Alert cleared. Support accepted the report.";
    case "cleared": return "Alert cleared. Email not confirmed. Retry from History.";
    case "changed": return "The operation changed. Review its current status.";
    case "not_cleared": return "Support accepted the report. Refresh to check the device alert.";
  }
}

/** The report transport owns its deadline. A normal provider response can take longer than a queue read. */
export async function reportSyncIssue(siteId: string, rowId: string) {
  const fallback = "Refresh the review before trying again. The operation is unchanged.";
  try {
    const outcome = await reportOutboxToSupport(siteId, rowId);
    void Promise.resolve().then(() => refreshPosSyncCounts(siteId)).catch(() => {});
    return outcome;
  } catch (failure) {
    if (failure instanceof PosSupportReportError || failure instanceof PosRemoteAccessUnavailableError) throw failure;
    throw new Error(fallback);
  }
}