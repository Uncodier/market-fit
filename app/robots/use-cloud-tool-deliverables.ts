import { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import { cloudToolDeliverables, mergeCloudDeliverables, type CloudDeliverable, type CloudFileActivity } from './cloud-tool-deliverables'
import { fetchCloudToolDeliverables } from './fetch-cloud-tool-deliverables'

const EMPTY_FILES: CloudDeliverable[] = []

/** The workspace discovers one receipt after chat startup. The open viewer reads
 * every revision, including those outside the first history page. */
export function useReceiptRead(instanceId: string | null, siteId: string | null, latestOnly: boolean) {
  const access = useRobotDashboardScope()
  const allowed = !!access && access.siteId === siteId
  return useSWR<CloudDeliverable[]>(
    allowed && instanceId && siteId ? [latestOnly ? 'robots_latest_receipt' : 'robots_file_receipts', siteId, instanceId, access.actorId, access.revision] as const : null,
    ([, site, instance]: readonly [string, string, string, string, string | number]) => fetchCloudToolDeliverables(instance, site, latestOnly),
    { keepPreviousData: false, revalidateOnFocus: false, dedupingInterval: 60_000, shouldRetryOnError: false },
  )
}

export function useCloudToolDeliverables(instanceId: string | null, siteId: string | null, mode: 'discover' | 'full' = 'full') {
  const access = useRobotDashboardScope()
  const allowed = !!access && access.siteId === siteId
  const scope = JSON.stringify([siteId, instanceId, access?.actorId, access?.revision])
  const [observed, setObserved] = useState({ scope, files: EMPTY_FILES, ready: false })
  if (observed.scope !== scope) setObserved({ scope, files: EMPTY_FILES, ready: false })
  const ready = observed.scope === scope && observed.ready
  const { data: history, isLoading } = useReceiptRead(mode === 'full' || ready ? instanceId : null, siteId, mode === 'discover')

  const observeLogs = useCallback((logs: readonly CloudFileActivity[]) => {
    if (!allowed || !instanceId || !siteId) return
    const receipts = cloudToolDeliverables(logs, instanceId, siteId)
    setObserved(previous => {
      if (previous.scope !== scope) return previous
      if (!receipts.length) return previous.ready ? previous : { ...previous, ready: true }
      const files = mergeCloudDeliverables(previous.files, receipts)
      return files.length === previous.files.length && files.every((file, i) => file === previous.files[i])
        ? previous : { scope, files, ready: true }
    })
  }, [allowed, instanceId, siteId, scope])
  const files = useMemo(() => mergeCloudDeliverables(history ?? [], observed.scope === scope ? observed.files : EMPTY_FILES),
    [history, observed, scope])
  return { files, observeLogs, pending: isLoading }
}