import { PosSupportReportError, reportOutboxToSupport } from "../local/report-outbox-to-support";
import { PosRemoteAccessUnavailableError } from "../local/remote-permission";
import { refreshPosSyncCounts } from "../local/sync-engine";
import { waitForSyncDialog } from "./sync-dialog-wait";

/** A slow report may still be accepted after the dialog stops waiting. */
export async function reportSyncIssue(siteId: string, rowId: string) {
  const fallback = "Refresh the review before trying again. The operation is unchanged.";
  try {
    return await waitForSyncDialog(reportOutboxToSupport(siteId, rowId).then(outcome => {
      void refreshPosSyncCounts(siteId);
      return outcome;
    }), fallback);
  } catch (failure) {
    if (failure instanceof PosSupportReportError || failure instanceof PosRemoteAccessUnavailableError) throw failure;
    throw new Error(fallback);
  }
}