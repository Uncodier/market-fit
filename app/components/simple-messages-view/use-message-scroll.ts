import { useState, useRef, useLayoutEffect, useCallback } from "react"
import { useComposerClearance } from './use-composer-clearance'
import type { WorkspaceMessagesViewProps, InstanceLog } from "./types"
import { useConversationFollow, useFollowObservers, scrollPosition, SCROLL_POSITION_EPSILON_PX } from './use-conversation-follow'

export function useMessageScroll(activeRobotInstance: WorkspaceMessagesViewProps["activeRobotInstance"], setIsStepIndicatorExpanded: (value: boolean) => void) {
  const scrollToBottomImmediateRef = useRef<(() => void) | null>(null)
  const [bottomPadding, setBottomPadding] = useState(150)
  const bottomContainerRef = useRef<HTMLDivElement>(null)
  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const follow = useConversationFollow(activeRobotInstance?.id)
  const { resumeFollowing, scrollToBottomImmediateIfStuck } = follow
  useLayoutEffect(() => {
    scrollToBottomImmediateRef.current = scrollToBottomImmediateIfStuck
  }, [scrollToBottomImmediateIfStuck])

  const jumpToLatestLogs = useCallback(() => {
    setIsStepIndicatorExpanded(false)
    resumeFollowing()
  }, [resumeFollowing, setIsStepIndicatorExpanded])

  return { bottomPadding, setBottomPadding, bottomContainerRef, scrollToBottomImmediateRef, messagesEndRef, ...follow, jumpToLatestLogs, scrollToBottom: resumeFollowing }
}

interface PendingHistoryScroll {
  height: number
  firstLogId?: string
  anchor?: { id: string; offset: number }
  settled: boolean
}

function timelineElements(container: HTMLDivElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-timeline-item-id]'))
}

type MessageScrollEffectsOptions = ReturnType<typeof useMessageScroll> & {
  activeRobotInstance: WorkspaceMessagesViewProps["activeRobotInstance"]
  isLoadingLogs: boolean
  isLoadingPlans: boolean
  isLoadingMore: boolean
  logs: InstanceLog[]
  hasMoreLogs: boolean
  loadMoreLogs: () => Promise<void>
}

export function useMessageScrollEffects({
  bottomPadding, setBottomPadding, bottomContainerRef, messagesContainerRef, stickToBottomRef,
  setShowJumpToLatest, lastScrollTopRef, recordScroll,
  scrollContainerToBottomImmediate, scrollToBottomImmediateIfStuck, activeRobotInstance, isLoadingLogs,
  isLoadingMore, logs, hasMoreLogs, loadMoreLogs,
}: MessageScrollEffectsOptions) {
  const instanceId = activeRobotInstance?.id
  useComposerClearance(bottomContainerRef, bottomPadding, setBottomPadding, isLoadingLogs, instanceId)
  useFollowObservers({ messagesContainerRef, stickToBottomRef, scrollToBottomImmediateIfStuck }, instanceId, isLoadingLogs)
  const initializedViewRef = useRef<{ instanceId?: string; container: HTMLDivElement } | null>(null)
  const pendingHistoryRef = useRef<PendingHistoryScroll | null>(null)
  const [, setHistoryRevision] = useState(0)

  useLayoutEffect(() => {
    return () => {
      initializedViewRef.current = null
      pendingHistoryRef.current = null
    }
  }, [instanceId])

  // Run before every paint: cached conversations may never enter a loading state,
  // and streamed text, collapsed tools, and plans can change height without new logs.
  useLayoutEffect(() => {
    const container = messagesContainerRef.current
    if (isLoadingLogs || !container) return

    const initialized = initializedViewRef.current
    if (initialized?.instanceId !== instanceId || initialized?.container !== container) {
      initializedViewRef.current = { instanceId, container }
      pendingHistoryRef.current = null
      stickToBottomRef.current = true
      setShowJumpToLatest(false)
      scrollContainerToBottomImmediate()
    }

    const pending = pendingHistoryRef.current
    if (pending && !isLoadingMore) {
      const prepended = logs[0]?.id !== pending.firstLogId
      if (prepended && !stickToBottomRef.current) {
        // Preserve any scrolling that occurred while the older page was in flight.
        const anchor = pending.anchor
        const element = anchor && timelineElements(container).find(item => item.dataset.timelineItemId === anchor.id)
        const shift = element && anchor
          ? element.getBoundingClientRect().top + container.scrollTop - anchor.offset
          : container.scrollHeight - pending.height
        container.scrollTop += shift
        lastScrollTopRef.current = scrollPosition(container).top
        pending.height = container.scrollHeight
        pending.firstLogId = logs[0]?.id
        if (element && anchor) anchor.offset = element.getBoundingClientRect().top + container.scrollTop
      }
      if (pending.settled) pendingHistoryRef.current = null
    }

    scrollToBottomImmediateIfStuck()
  })

  const loadEarlier = useCallback(() => {
    const container = messagesContainerRef.current
    if (!container || !hasMoreLogs || isLoadingLogs || isLoadingMore || pendingHistoryRef.current) return

    // A button press can be the first reading gesture when the page fits without scrolling.
    stickToBottomRef.current = false
    const anchor = timelineElements(container).find(item =>
      item.getBoundingClientRect().bottom >= container.getBoundingClientRect().top
    )
    const pending: PendingHistoryScroll = {
      height: container.scrollHeight, firstLogId: logs[0]?.id, settled: false,
      anchor: anchor ? {
        id: anchor.dataset.timelineItemId!,
        offset: anchor.getBoundingClientRect().top + container.scrollTop,
      } : undefined,
    }
    pendingHistoryRef.current = pending
    void loadMoreLogs().catch(() => {
      // The data hook reports fetch failures; keep the current viewport on retry.
    }).finally(() => {
      if (pendingHistoryRef.current !== pending) return
      pending.settled = true
      setHistoryRevision(revision => revision + 1)
    })
  }, [messagesContainerRef, stickToBottomRef, hasMoreLogs, isLoadingLogs, isLoadingMore, loadMoreLogs, logs])

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const previousTop = lastScrollTopRef.current
    const { top, distance } = scrollPosition(e.currentTarget)
    // Reconcile visibility even for stationary events after viewport/content resizing.
    recordScroll()
    // A bottom clamp after resizing or Safari's rebound is not an upward gesture.
    if (top < previousTop && distance > SCROLL_POSITION_EPSILON_PX && top < 100) loadEarlier()
  }, [lastScrollTopRef, recordScroll, loadEarlier])

  return { handleScroll, loadEarlier }
}
