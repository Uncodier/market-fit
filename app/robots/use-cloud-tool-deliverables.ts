import { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import { cloudToolDeliverables, mergeCloudDeliverables, type CloudDeliverable, type CloudFileActivity } from './cloud-tool-deliverables'
import { fetchCloudToolDeliverables } from './fetch-cloud-tool-deliverables'

const EMPTY_FILES: CloudDeliverable[] = []

/** Files reads its own receipts. Only the chat registers for history revalidation. */
export function useCloudToolDeliverables(instanceId: string | null, siteId: string | null) {
  const scope = JSON.stringify([siteId, instanceId])
  const { data: history } = useSWR<CloudDeliverable[]>(
    instanceId && siteId ? ['instance_cloud_files', siteId, instanceId] : null,
    ([, site, instance]: [string, string, string]) => fetchCloudToolDeliverables(instance, site),
    { keepPreviousData: false, revalidateOnFocus: false, dedupingInterval: 60_000, errorRetryCount: 2 },
  )
  const [observed, setObserved] = useState({ scope, files: EMPTY_FILES })
  if (observed.scope !== scope) setObserved({ scope, files: EMPTY_FILES })

  const observeLogs = useCallback((logs: readonly CloudFileActivity[]) => {
    if (!instanceId || !siteId) return
    const receipts = cloudToolDeliverables(logs, instanceId, siteId)
    if (receipts.length) setObserved(previous => {
      if (previous.scope !== scope) return previous
      const files = mergeCloudDeliverables(previous.files, receipts)
      return files.length === previous.files.length && files.every((file, i) => file === previous.files[i])
        ? previous : { scope, files }
    })
  }, [instanceId, siteId, scope])
  const files = useMemo(() => mergeCloudDeliverables(history ?? [], observed.scope === scope ? observed.files : EMPTY_FILES),
    [history, observed, scope])
  return { files, observeLogs }
}