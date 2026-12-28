import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react'
import useSWR from 'swr'
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import type { InstanceLog } from '../types'
import { collapseDuplicateUserActions } from './send-message-reliability'
import { excludeQueuedUserLogs } from './command-queue'
import { subscribeInstanceLogsRealtime } from './subscribeInstanceLogsRealtime'
import { hasFinishedLatestUserAction, isActionForWaitingTurn, latestUserAction } from './instance-log-lifecycle'
import { useLiveInstanceLogs } from './use-live-instance-logs'
import { useOptimisticUserMessages } from './use-optimistic-user-messages'
import { HISTORY_PAGE_SIZE, InstanceHistoryError, readInstanceHistoryPage } from './instance-history-page'

const INSTANCE_LOG_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type HistoryPatch = (rows: InstanceLog[]) => InstanceLog[]

function hasToolDetails(log: InstanceLog): boolean {
  return log.details_deferred === true || Boolean((log.tool_name || log.toolName || log.log_type === 'tool_call' || log.log_type === 'tool_result')
    && (log.screenshot_base64 || Object.keys(log.tool_result || {}).length || Object.keys(log.details || {}).length))
}

interface UseInstanceLogsProps {
  activeRobotInstance?: { id?: string; site_id?: string; status?: string } | null
  waitingForMessageId?: string | null
  onScrollToBottom?: () => void
  onScrollToBottomImmediate?: () => void
  onResponseReceived?: () => void
  currentSiteId?: string | null
  onHistoryChange?: (logs: readonly InstanceLog[]) => void
}

export const useInstanceLogs = ({
  activeRobotInstance,
  waitingForMessageId,
  onScrollToBottom,
  onScrollToBottomImmediate,
  onResponseReceived,
  currentSiteId, onHistoryChange,
}: UseInstanceLogsProps) => {
  const access = useRobotDashboardScope()
  const instanceId = currentSiteId && access?.siteId === currentSiteId && (!activeRobotInstance?.site_id || activeRobotInstance.site_id === currentSiteId)
    ? activeRobotInstance?.id : undefined
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadMoreFailed, setLoadMoreFailed] = useState(false)
  const isLoadingMoreRef = useRef(false)
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const [collapsedSystemMessages, setCollapsedSystemMessages] = useState<Set<string>>(new Set())
  const [collapsedToolDetails, setCollapsedToolDetails] = useState<Set<string>>(new Set())
  const [expandedToolGroups, setExpandedToolGroups] = useState<Set<string>>(new Set())
  const currentRobotInstanceIdRef = useRef<string | null>(instanceId ?? null)
  const actor = access?.actorId, revision = access?.revision
  const scope = useMemo(() => ({ instanceId, siteId: currentSiteId, actor, revision }), [instanceId, currentSiteId, actor, revision])
  const [presentationScope, setPresentationScope] = useState(scope)
  if (presentationScope !== scope) {
    setPresentationScope(scope)
    setHasMoreLogs(false)
    setIsLoadingMore(false)
    setLoadMoreFailed(false)
    setCollapsedSystemMessages(new Set())
    setCollapsedToolDetails(new Set())
    setExpandedToolGroups(new Set())
  }
  const activeScope = useRef<typeof scope | null>(scope)
  const initializedScope = useRef<typeof scope | null>(null)
  const refreshInFlight = useRef<typeof scope | null>(null)
  const historyReceived = useRef(false)
  const pendingPatches = useRef<HistoryPatch[]>([])
  const acceptingColdPatches = useRef(true)
  const waitingForMessageIdRef = useRef<string | null | undefined>(waitingForMessageId)
  const onResponseReceivedRef = useRef(onResponseReceived)
  const loadInstanceLogsRef = useRef<() => Promise<void>>(async () => {})

  useEffect(() => {
    waitingForMessageIdRef.current = waitingForMessageId
  }, [waitingForMessageId])

  useEffect(() => {
    onResponseReceivedRef.current = onResponseReceived
  }, [onResponseReceived])

  // This is the only owner of the history key. A read-only SWR subscriber can
  // intercept mutate(), invalidating a request without starting its replacement.
  const { data: logsData, error, isLoading: isLoadingLogs, isValidating, mutate } = useSWR<InstanceLog[], Error>(
    instanceId && currentSiteId && access ? ['instance_logs', currentSiteId, instanceId, access.actorId, access.revision] as const : null,
    ([, site, instance]: readonly [string, string, string, string, string | number]) =>
      readInstanceHistoryPage(site, instance, undefined, () => activeScope.current === scope),
    { keepPreviousData: false, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false }
  )
  const denied = error instanceof InstanceHistoryError && error.kind === 'denied'
  const historyFailure: InstanceHistoryError['kind'] | undefined = error && (denied || logsData === undefined)
    ? error instanceof InstanceHistoryError ? error.kind : 'unavailable' : undefined

  useEffect(() => {
    if (instanceId && !denied && logsData) onHistoryChange?.(logsData)
  }, [instanceId, denied, logsData, onHistoryChange])

  const persistedLogs = useMemo(() => excludeQueuedUserLogs(
    collapseDuplicateUserActions(
      (denied ? [] : logsData || []).filter(
        (log) => (!log.instance_id || log.instance_id === instanceId) && (!log.site_id || log.site_id === currentSiteId)
      )
    )
  ), [logsData, denied, instanceId, currentSiteId])
  const { logs, addOptimisticUserMessage } = useOptimisticUserMessages(persistedLogs, instanceId, currentSiteId, JSON.stringify([actor, revision]))
  const logsRef = useRef<InstanceLog[]>(logs)
  useLayoutEffect(() => { logsRef.current = logs }, [logs])
  
  const setLogs = useCallback((update: HistoryPatch) => {
    if (activeScope.current !== scope || !instanceId || !historyReceived.current) return
    void mutate((current = []) => update(current).filter(log =>
      (!log.instance_id || log.instance_id === instanceId) && (!log.site_id || log.site_id === currentSiteId)), false)
  }, [scope, instanceId, currentSiteId, mutate])

  useLayoutEffect(() => {
    activeScope.current = scope
    currentRobotInstanceIdRef.current = scope.instanceId ?? null
    historyReceived.current = false
    pendingPatches.current = []
    initializedScope.current = null
    refreshInFlight.current = null
    isLoadingMoreRef.current = false
    return () => { activeScope.current = null; currentRobotInstanceIdRef.current = null }
  }, [scope])

  const readyForLiveUpdates = !!instanceId && logsData !== undefined && !denied
  const awaitingFirstPage = !!instanceId && !readyForLiveUpdates && !denied && (!error || isValidating)
  useLayoutEffect(() => {
    historyReceived.current = readyForLiveUpdates
    acceptingColdPatches.current = awaitingFirstPage
    if (awaitingFirstPage) return
    const patches = pendingPatches.current.splice(0)
    if (readyForLiveUpdates && patches.length) {
      setLogs(rows => patches.reduce((current, patch) => patch(current), rows))
    }
  }, [readyForLiveUpdates, awaitingFirstPage, setLogs])

  const applyPage = useCallback((page: InstanceLog[], waitingId?: string | null) => {
    setLoadMoreFailed(false)
    const action = latestUserAction(page)
    const currentAction = latestUserAction(logsRef.current)
    if (action && waitingId === waitingForMessageIdRef.current && isActionForWaitingTurn(action, waitingId)
      && (!currentAction || currentAction.id === action.id) && hasFinishedLatestUserAction(page)) {
      onResponseReceivedRef.current?.()
    }
    setHasMoreLogs(page.length >= HISTORY_PAGE_SIZE)
    setCollapsedSystemMessages(new Set(page.filter(log => log.log_type === 'system' && log.message?.length > 200).map(log => log.id)))
    setCollapsedToolDetails(new Set(page.filter(hasToolDetails).map(log => log.id)))
    const scrollToBottom = onScrollToBottomImmediate ?? onScrollToBottom
    scrollToBottom?.()
  }, [onScrollToBottomImmediate, onScrollToBottom])

  // SWR's mount read supplies the initial page (including an actual empty page).
  // Do not invalidate that read to initialize presentation or subscribe to Realtime.
  useEffect(() => {
    if (!instanceId || !logsData || denied || initializedScope.current === scope) return
    initializedScope.current = scope
    applyPage(logsData, waitingForMessageIdRef.current)
  }, [scope, instanceId, logsData, denied, applyPage])

  const loadInstanceLogs = useCallback(async () => {
    if (!instanceId || activeScope.current !== scope || denied || isValidating || refreshInFlight.current === scope) return
    refreshInFlight.current = scope
    const waitingId = waitingForMessageIdRef.current
    try {
      const page = await mutate()
      if (page && activeScope.current === scope) {
        initializedScope.current = scope
        applyPage(page, waitingId)
      }
    } finally {
      if (refreshInFlight.current === scope) refreshInFlight.current = null
    }
  }, [scope, instanceId, denied, isValidating, mutate, applyPage])

  useEffect(() => {
    loadInstanceLogsRef.current = loadInstanceLogs
  }, [loadInstanceLogs])

  // Load older logs on demand
  const loadMoreLogs = useCallback(async () => {
    if (!instanceId || !currentSiteId || denied || activeScope.current !== scope || isLoadingMoreRef.current || !hasMoreLogs || logs.length === 0) {
      return
    }

    const oldestPersistedLog = logs.find((log) => INSTANCE_LOG_ID_PATTERN.test(log.id))
    if (!oldestPersistedLog) {
      setHasMoreLogs(false)
      return
    }
    setIsLoadingMore(true)
    setLoadMoreFailed(false)
    isLoadingMoreRef.current = true
    try {
      const page = await readInstanceHistoryPage(currentSiteId, instanceId, oldestPersistedLog)
      if (activeScope.current !== scope) return
      setHasMoreLogs(page.length === HISTORY_PAGE_SIZE)
      if (!page.length) return
      setLogs(current => {
        const ids = new Set(current.map(log => log.id))
        return [...page.filter(log => !ids.has(log.id)), ...current]
      })
      const longMessages = page.filter(log => log.log_type === 'system' && log.message?.length > 200).map(log => log.id)
      const tools = page.filter(hasToolDetails).map(log => log.id)
      if (longMessages.length) setCollapsedSystemMessages(current => new Set([...current, ...longMessages]))
      if (tools.length) setCollapsedToolDetails(current => new Set([...current, ...tools]))
    } catch (error) {
      if (activeScope.current !== scope) return
      setLoadMoreFailed(true)
      console.error('Error in loadMoreLogs:', error)
    } finally {
      if (activeScope.current === scope) {
        setIsLoadingMore(false)
        isLoadingMoreRef.current = false
      }
    }
  }, [scope, instanceId, currentSiteId, denied, hasMoreLogs, logs, setLogs])

  const patchLogDetails = useCallback((logId: string, patch: Record<string, unknown>) => {
    setLogs((prevLogs: InstanceLog[]) =>
      prevLogs.map((log) =>
        log.id === logId
          ? { ...log, details: { ...(log.details || {}), ...patch } }
          : log
      )
    )
  }, [setLogs])

  const confirmCompletion = useCallback((id: string, requestId: string) => {
    setLogs(rows => rows.map(row => row.id === id && row.trusted_user_action === true &&
      row.user_id === actor && row.details?.request_id === requestId && row.details.status === 'running'
      ? { ...row, details: { ...row.details, status: 'completed' } } : row))
  }, [actor, setLogs])

  // Collapsing toggles
  const toggleSystemMessageCollapse = (logId: string) => {
    setCollapsedSystemMessages((prev: Set<string>) => {
      const newSet = new Set(prev)
      if (newSet.has(logId)) newSet.delete(logId)
      else newSet.add(logId)
      return newSet
    })
  }

  const toggleAllSystemMessages = () => {
    const systemMessages = logs.filter((log: InstanceLog) => log.log_type === 'system')
    const allCollapsed = systemMessages.every((log: InstanceLog) => collapsedSystemMessages.has(log.id))
    
    if (allCollapsed) setCollapsedSystemMessages(new Set())
    else setCollapsedSystemMessages(new Set(systemMessages.map((log: InstanceLog) => log.id)))
  }

  const toggleToolDetails = (logId: string) => {
    setCollapsedToolDetails((prev: Set<string>) => {
      const newSet = new Set(prev)
      if (newSet.has(logId)) newSet.delete(logId)
      else newSet.add(logId)
      return newSet
    })
  }

  const toggleToolGroup = (groupId: string) => {
    setExpandedToolGroups((prev: Set<string>) => {
      const newSet = new Set(prev)
      if (newSet.has(groupId)) newSet.delete(groupId)
      else newSet.add(groupId)
      return newSet
    })
  }

  const toggleAllToolDetails = () => {
    const logsWithTools = logs.filter(hasToolDetails)
    const allCollapsed = logsWithTools.every((log: InstanceLog) => collapsedToolDetails.has(log.id))
    
    if (allCollapsed) setCollapsedToolDetails(new Set())
    else setCollapsedToolDetails(new Set(logsWithTools.map((log: InstanceLog) => log.id)))
  }

  // Subscribe without refetching. Buffer cold changes: mutating the SWR key
  // before its first page settles would discard that page in favor of a patch.
  useEffect(() => {
    if (!instanceId || denied) return
    const patchHistory = (update: HistoryPatch) => {
      if (activeScope.current !== scope) return
      if (historyReceived.current) setLogs(update)
      else if (acceptingColdPatches.current) pendingPatches.current.push(update)
    }
    return subscribeInstanceLogsRealtime({
      instanceId,
      siteId: scope.siteId,
      logsRef,
      currentRobotInstanceIdRef,
      waitingForMessageIdRef,
      onResponseReceivedRef,
      loadInstanceLogsRef,
      setLogs: patchHistory,
      setCollapsedSystemMessages,
      setCollapsedToolDetails,
    })
  }, [scope, instanceId, denied, setLogs])

  useLiveInstanceLogs({
    siteId: currentSiteId,
    // A poll is a delta, never the initial history snapshot.
    instanceId: readyForLiveUpdates ? instanceId : undefined,
    instanceStatus: activeRobotInstance?.status,
    waitingForMessageId,
    logs,
    setLogs,
  })

  return {
    logs: denied ? [] : logs,
    isLoadingLogs: Boolean(instanceId && !historyFailure && logsData === undefined && isLoadingLogs),
    historyFailure,
    isRetryingHistory: Boolean(historyFailure && isValidating),
    isLoadingMore,
    loadMoreFailed,
    hasMoreLogs,
    collapsedSystemMessages,
    collapsedToolDetails,
    expandedToolGroups,
    loadInstanceLogs,
    loadMoreLogs,
    addOptimisticUserMessage,
    patchLogDetails,
    confirmCompletion,
    toggleSystemMessageCollapse,
    toggleAllSystemMessages,
    toggleToolDetails,
    toggleToolGroup,
    toggleAllToolDetails
  }
}
