import { createClient } from '@/lib/supabase/client'
import { InstanceLog } from '../types'
import { markUserLogWorkflowStatus } from './send-message-reliability'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { canAutoStopUserAction, isActionForWaitingTurn, isSettledUserAction, latestUserAction } from './instance-log-lifecycle'
import { matchesOptimisticUserMessage } from './use-optimistic-user-messages'
import { summarizeInstanceLog } from '../instance-history-summary'
import { isLiveSnapshot } from './live-log-snapshots'
import { isCycleDiagnostic } from '../log-provenance'

export { isTerminalAgentResponse } from './instance-log-lifecycle'

type SetLogs = (updater: (prevLogs: InstanceLog[]) => InstanceLog[]) => void
let detailRevision = 0
type LogPayload =
  | { eventType: 'INSERT' | 'UPDATE'; new: InstanceLog; old?: Partial<InstanceLog> }
  | { eventType: 'DELETE'; new?: Partial<InstanceLog>; old: Pick<InstanceLog, 'id'> & Partial<InstanceLog> }

export function subscribeInstanceLogsRealtime(params: {
  instanceId: string
  siteId?: string | null
  logsRef: MutableRefObject<InstanceLog[]>
  currentRobotInstanceIdRef: MutableRefObject<string | null>
  waitingForMessageIdRef: MutableRefObject<string | null | undefined>
  onResponseReceivedRef: MutableRefObject<(() => void) | undefined>
  loadInstanceLogsRef: MutableRefObject<() => Promise<void>>
  setLogs: SetLogs
  setCollapsedSystemMessages: Dispatch<SetStateAction<Set<string>>>
  setCollapsedToolDetails: Dispatch<SetStateAction<Set<string>>>
}): () => void {
  const {
    instanceId,
    siteId,
    logsRef,
    currentRobotInstanceIdRef,
    waitingForMessageIdRef,
    onResponseReceivedRef,
    loadInstanceLogsRef,
    setLogs,
    setCollapsedSystemMessages,
    setCollapsedToolDetails,
  } = params

  const supabase = createClient()
  let currentChannel: ReturnType<typeof supabase.channel> | null = null
  let visibilityTimeout: NodeJS.Timeout | null = null
  let retryCount = 0
  let retryTimeout: NodeJS.Timeout | null = null
  let disposed = false
  let channelStatus = 'CLOSED'
  const stoppingLogIds = new Set<string>()
  const notifiedLogIds = new Set<string>()

  const updateLogs: SetLogs = (updater) => {
    logsRef.current = updater(logsRef.current)
    setLogs(updater)
  }

  const notifyCompletion = (action: InstanceLog) => {
    if (notifiedLogIds.has(action.id) || latestUserAction(logsRef.current)?.id !== action.id
      || !isActionForWaitingTurn(action, waitingForMessageIdRef.current)) return
    notifiedLogIds.add(action.id)
    onResponseReceivedRef.current?.()
  }

  const stopLegacyUserLog = (response: InstanceLog) => {
    const action = latestUserAction(logsRef.current)
    if (!action || !canAutoStopUserAction(action, response) || stoppingLogIds.has(action.id)) return
    stoppingLogIds.add(action.id)
    // Keep effects outside state updaters (React/SWR may evaluate them again).
    void markUserLogWorkflowStatus({ logId: action.id, status: 'stopped', completionLog: response })
      .then((saved) => {
        if (!saved || disposed || currentRobotInstanceIdRef.current !== instanceId) return
        updateLogs((logs) => logs.map((log) =>
          log.id === action.id && canAutoStopUserAction(log, response)
            ? { ...log, details: { ...log.details, status: 'stopped' } }
            : log
        ))
        notifyCompletion(action)
      })
      .catch(() => { console.error('Failed to settle legacy assistant response') })
      .finally(() => { stoppingLogIds.delete(action.id) })
  }

  const observeCompletion = (log: InstanceLog) => {
    if (isSettledUserAction(log) && latestUserAction(logsRef.current)?.id === log.id) {
      notifyCompletion(log)
    } else {
      stopLegacyUserLog(log)
    }
  }

  const onRealtimePayload = (payload: LogPayload) => {
    if (disposed || currentRobotInstanceIdRef.current !== instanceId) return
    if (payload?.new?.instance_id && payload.new.instance_id !== currentRobotInstanceIdRef.current) return
    if (payload?.old?.instance_id && payload.old.instance_id !== currentRobotInstanceIdRef.current) return
    if (siteId && payload.eventType !== 'DELETE' && (payload.new.site_id !== siteId || payload.new.instance_id !== instanceId)) return
    if (siteId && payload.old?.site_id && payload.old.site_id !== siteId) return
    if (payload.eventType !== 'DELETE' && isCycleDiagnostic(payload.new)) {
      if (payload.eventType === 'UPDATE') updateLogs(logs => logs.filter(log => log.id !== payload.new.id))
      return
    }

    if (payload.eventType === 'INSERT') {
      const newLog = summarizeInstanceLog(payload.new)
      if (newLog.log_type === 'user_action' && newLog.details?.status === 'queued') return

      updateLogs((prevLogs: InstanceLog[]) => {
        if (newLog.log_type === 'user_action') {
          const tempMessageIndex = prevLogs.findIndex((log: InstanceLog) =>
            matchesOptimisticUserMessage(log, newLog)
          )

          if (tempMessageIndex !== -1) {
            const updatedLogs = [...prevLogs]
            updatedLogs[tempMessageIndex] = newLog
            return updatedLogs
          }
        }

        const existing = prevLogs.find(log => log.id === newLog.id)
        if (existing) return isLiveSnapshot(existing) ? prevLogs.map(log => log === existing ? newLog : log) : prevLogs
        return [...prevLogs, newLog]
      })

      if (newLog.log_type === 'system' && (newLog.message?.length || 0) > 200) {
        setCollapsedSystemMessages((prev: Set<string>) => new Set(prev).add(newLog.id))
      }

      if (newLog.details_deferred) {
        setCollapsedToolDetails((prev: Set<string>) => new Set(prev).add(newLog.id))
      }

      observeCompletion(newLog)
    } else if (payload.eventType === 'UPDATE') {
      const updatedLog = summarizeInstanceLog(payload.new)
      // A change confined to deferred columns still invalidates this row's
      // open disclosure. Make it visible to SWR's structural comparison.
      if (updatedLog.details_deferred) updatedLog.detail_revision = ++detailRevision
      const confirmsPreview = logsRef.current.some(log => matchesOptimisticUserMessage(log, updatedLog))
      updateLogs((prevLogs: InstanceLog[]) => {
        const withoutPreview = prevLogs.filter(log => !matchesOptimisticUserMessage(log, updatedLog))
        if (withoutPreview.some(log => log.id === updatedLog.id)) {
          return withoutPreview.map(log => log.id === updatedLog.id ? updatedLog : log)
        }
        return confirmsPreview ? [...withoutPreview, updatedLog] : withoutPreview
      })
      observeCompletion(updatedLog)
    } else if (payload.eventType === 'DELETE') {
      const id = payload.old.id
      updateLogs((prevLogs: InstanceLog[]) => prevLogs.filter(log => log.id !== id))
    }
  }

  const handleRetry = () => {
    if (
      disposed ||
      document.visibilityState === 'hidden' ||
      !navigator.onLine ||
      channelStatus === 'SUBSCRIBED' ||
      channelStatus === 'SUBSCRIBING'
    ) return
    if (retryTimeout) clearTimeout(retryTimeout)
    const baseDelay = Math.min(1000 * Math.pow(2, retryCount), 30000)
    const delay = Math.round(baseDelay * (0.8 + Math.random() * 0.4))
    retryCount++
    retryTimeout = setTimeout(() => { subscribe() }, delay)
  }

  const subscribe = () => {
    if (disposed) return
    if (retryTimeout) {
      clearTimeout(retryTimeout)
      retryTimeout = null
    }
    if (currentChannel) {
      try { supabase.removeChannel(currentChannel) } catch { /* ignore */ }
    }

    channelStatus = 'SUBSCRIBING'
    const channelId = `instance_logs_${instanceId}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
    const newChannel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'instance_logs',
          filter: `instance_id=eq.${instanceId}`
        },
        onRealtimePayload
      )

    currentChannel = newChannel

    newChannel.subscribe((status: string) => {
      if (disposed || currentChannel !== newChannel) return
      channelStatus = status
      if (status === 'SUBSCRIBED') {
        retryCount = 0
        if (retryTimeout) {
          clearTimeout(retryTimeout)
          retryTimeout = null
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        handleRetry()
      }
    })
  }

  subscribe()

  const handleVisibility = () => {
    if (!disposed && document.visibilityState === 'visible' && navigator.onLine) {
      if (visibilityTimeout) clearTimeout(visibilityTimeout)
      visibilityTimeout = setTimeout(() => {
        loadInstanceLogsRef.current()
        if (channelStatus !== 'SUBSCRIBED' && channelStatus !== 'SUBSCRIBING') {
          retryCount = 0
          subscribe()
        }
      }, 1000)
    }
  }

  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('online', handleVisibility)

  return () => {
    disposed = true
    if (retryTimeout) clearTimeout(retryTimeout)
    if (visibilityTimeout) clearTimeout(visibilityTimeout)
    document.removeEventListener('visibilitychange', handleVisibility)
    window.removeEventListener('online', handleVisibility)
    if (currentChannel) {
      try { supabase.removeChannel(currentChannel) } catch { /* ignore */ }
    }
    channelStatus = 'CLOSED'
  }
}
