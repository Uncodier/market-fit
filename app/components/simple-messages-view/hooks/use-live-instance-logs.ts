import { useEffect } from 'react'
import type { InstanceLog } from '../types'
import { fetchLiveInstanceLogs } from './fetch-live-instance-logs'
import { summarizeInstanceLog } from '../instance-history-summary'
import { mergeLiveSummaries } from './live-log-snapshots'
import { isCycleDiagnostic } from '../log-provenance'

type SetLogs = (updater: (current: InstanceLog[]) => InstanceLog[]) => void

interface UseLiveInstanceLogsOptions {
  instanceId?: string
  siteId?: string | null
  instanceStatus?: string
  waitingForMessageId?: string | null
  logs: InstanceLog[]
  setLogs: SetLogs
}

export function useLiveInstanceLogs({
  instanceId,
  siteId,
  instanceStatus,
  waitingForMessageId,
  logs,
  setLogs,
}: UseLiveInstanceLogsOptions): void {
  const hasInFlightLog = logs.some(
    (log) =>
      log.details?.streaming === true
      || (log.log_type === 'user_action' && log.details?.status === 'running'),
  )
  const shouldTrackExecution =
    Boolean(waitingForMessageId)
    || hasInFlightLog
    || ['starting', 'pending', 'initializing', 'running'].includes(
      instanceStatus || '',
    )

  useEffect(() => {
    if (!instanceId || !shouldTrackExecution) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let retryDelay = 2000

    const poll = async () => {
      try {
        if (document.visibilityState === 'hidden' || !navigator.onLine) {
          retryDelay = 4000
          return
        }
        const liveLogs = await fetchLiveInstanceLogs(instanceId)
        retryDelay = liveLogs.length > 0 ? 1500 : 3000
        if (!disposed && liveLogs.length > 0) {
          // Live text snapshots omit site_id but identify the instance on the
          // scoped request. Reject conflicting scopes before merging by id.
          const summaries = liveLogs.filter(log => log?.id && log.instance_id === instanceId
            && (!siteId || !log.site_id || log.site_id === siteId) && !isCycleDiagnostic(log)).map(summarizeInstanceLog)
          if (summaries.length) setLogs(current => mergeLiveSummaries(current, summaries))
        }
      } catch {
        retryDelay = Math.min(Math.max(retryDelay * 2, 4000), 15000)
      } finally {
        if (!disposed) timer = setTimeout(poll, retryDelay)
      }
    }

    void poll()
    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
    }
  }, [instanceId, siteId, shouldTrackExecution, setLogs])
}
