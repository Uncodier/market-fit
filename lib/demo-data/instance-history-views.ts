import { summarizeInstanceLog } from '@/app/components/simple-messages-view/instance-history-summary'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

/** Mirror the database read models for the already-selected, in-memory demo only. */
export function demoInstanceHistoryView(view: string, logs: InstanceLog[], demoSiteId: string) {
  const rows = logs.filter(row => row.site_id === demoSiteId)
  if (view === 'instance_log_history') return rows.map(summarizeInstanceLog)
  if (view === 'instance_log_execution_details') return rows.flatMap(row => {
    const header = summarizeInstanceLog(row)
    return header.details_deferred && !header.details?.private_arguments ? [{ ...row, log_type: header.log_type }] : []
  })
  return rows.flatMap(row => {
    const receipt = summarizeInstanceLog(row).file_receipt
    return receipt ? [{ id: row.id, site_id: demoSiteId, created_at: row.created_at, ...receipt }] : []
  })
}