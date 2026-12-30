"use client"

import { useExternalMessageEvents } from "./use-external-message-events"
import { useConnectorSelection } from '@/app/robots/use-connector-selection'
import { supportsCanvasAsk, supportsWorkspaceShortcuts } from '../screen-assistant/workspace-shortcut-mode'
import { buildMessageTimeline } from "./message-timeline"
import { useMessageScroll, useMessageScrollEffects } from "./use-message-scroll"

import React, { useState, useRef, useEffect, useCallback } from 'react'

import { useTheme } from "@/app/context/ThemeContext"
import { useSite } from '@/app/context/SiteContext'
import { useLayout } from '@/app/context/LayoutContext'
import { useIsMobile } from '@/app/hooks/use-mobile-view'
import { useToast } from '@/app/components/ui/use-toast'
import { useSearchParams, useRouter } from "next/navigation"
import { useRobots } from '@/app/context/RobotsContext'
import { useOptimizedMessageState } from '@/app/hooks/useOptimizedMessageState'
import { useAuthContext } from '@/app/components/auth/auth-provider'
import { useUserProfile } from './hooks/useUserProfile'

// Import types
import { WorkspaceMessagesViewProps, InstanceLog, SelectedContextIds, ImageParameters, VideoParameters, AudioParameters } from './types'
import { applyVideoParameterChange } from './media-parameter-normalization'

// Import hooks
import { useInstanceLogs } from './hooks/useInstanceLogs'
import { useTurnLogRecovery } from './hooks/use-turn-log-recovery'
import { useInstancePlans } from './hooks/useInstancePlans'
import { useRequirementStatus } from './hooks/useRequirementStatus'
import { useRobotInstance } from './hooks/useRobotInstance'
import { useMessageSending } from './hooks/useMessageSending'
import { useAskEffort } from './hooks/use-ask-effort'
import { useStepManagement } from './hooks/useStepManagement'
import { useBacklogManagement } from './hooks/useBacklogManagement'
import { useInstanceAssets } from './hooks/useInstanceAssets'

import { type SkillSelection } from './components/SkillSelector'

import { usePendingWork } from './hooks/usePendingWork'
import { useRunningWorkflow } from './hooks/useRunningWorkflow'
import { useCanvasReplies } from './hooks/use-canvas-replies'

const SCROLL_BOTTOM_THRESHOLD_PX = 80

export function useSimpleMessagesView({
  className = "", activeRobotInstance, selectedConversationId, hostScreen, beginCanvasTurn, connectorHint, createCanvasInstance, createConnectorInstance, isBrowserVisible = false,
  onMessageSent, onNewInstanceCreated, onHistoryChange, hasTopHeaderSpace = true, assistantPane = false,
}: WorkspaceMessagesViewProps) {
  const [skillSelection, setSkillSelection] = useState<SkillSelection>({ skill_mode: 'auto', skill_slugs: [] })
  const { isDarkMode } = useTheme()
  const { currentSite } = useSite()
  useEffect(() => { setSkillSelection({ skill_mode: 'auto', skill_slugs: [] }) }, [currentSite?.id])
  const { isLayoutCollapsed } = useLayout()
  const isMobile = useIsMobile()
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { refreshRobots } = useRobots()
  
  // Help owns a live frame. Don't restore a standalone or another host's unbound draft into it.
  const chatCacheKey = assistantPane ? undefined : activeRobotInstance?.id ? `chat-${activeRobotInstance.id}` : 'chat-new'
  const { message, setMessage, messageRef, handleMessageChange, clearMessage, textareaRef } = useOptimizedMessageState("", chatCacheKey)
  
  const { user } = useAuthContext()
  const effort = useAskEffort(!assistantPane && !hostScreen && !beginCanvasTurn, user?.id, currentSite?.id, activeRobotInstance, selectedConversationId)
  const { replies: canvasReplies, add: onCanvasReply } = useCanvasReplies(user?.id, currentSite?.id,
    activeRobotInstance?.site_id === currentSite?.id && !activeRobotInstance?.is_archived ? activeRobotInstance?.id : undefined, selectedConversationId ?? activeRobotInstance?.id)
  const connectorSelection = useConnectorSelection(connectorHint, currentSite?.id, user?.id, activeRobotInstance)
  const { connector } = connectorSelection
  const { userProfile } = useUserProfile(user?.id)
  

  // Reset state when site changes, but carefully preserve cache behavior
  // Note: We deliberately do NOT call clearMessage() here anymore to avoid 
  // wiping the localStorage cache during initial mount or harmless re-renders.
  useEffect(() => {
    // Only reset context/UI states when site ID actually changes
    if (currentSite?.id) {
      // Reset selected context when site changes
      setSelectedContext({
        leads: [],
        contents: [],
        requirements: [],
        tasks: [],
        campaigns: [],
        quotations: [],
        deals: [],
        records: []
      })
      
      // Reset activity selection
      setSelectedActivity('ask')
      
      // Reset step indicator
      setIsStepIndicatorExpanded(false)
      
      // Clear recent user message IDs
      setRecentUserMessageIds(new Set())
      setLastUserMessage('')
      
      // We don't call clearMessage() here anymore to preserve cache
    }
  }, [currentSite?.id])
  
  // Create a RefObject for MessageInput compatibility
  const messageInputTextareaRef = useRef<HTMLTextAreaElement>(null) as React.RefObject<HTMLTextAreaElement>
  
  // State for UI
  const [selectedContext, setSelectedContext] = useState<SelectedContextIds>({
    leads: [],
    contents: [],
    requirements: [],
    tasks: [],
    campaigns: [],
    quotations: [],
    deals: [],
    records: []
  })
  const [selectedActivity, setSelectedActivity] = useState<string>('ask')
  const [isStepIndicatorExpanded, setIsStepIndicatorExpanded] = useState(false)
  const [isBacklogIndicatorExpanded, setIsBacklogIndicatorExpanded] = useState(false)

  const [isEditPendingModalOpen, setIsEditPendingModalOpen] = useState(false)
  const [editPendingId, setEditPendingId] = useState('')
  const [editPendingMessage, setEditPendingMessage] = useState('')

  const [recentUserMessageIds, setRecentUserMessageIds] = useState<Set<string>>(new Set())
  const [lastUserMessage, setLastUserMessage] = useState<string>('')
  
  // Media parameters state
  const [imageParameters, setImageParameters] = useState<ImageParameters>({
    format: 'PNG',
    aspectRatio: '1:1',
    quality: 'hd'
  })
  const [videoParameters, setVideoParameters] = useState<VideoParameters>({
    aspectRatio: '16:9',
    resolution: '720p',
    duration: 6
  })
  const [audioParameters, setAudioParameters] = useState<AudioParameters>({
    format: 'MP3',
    voice: 'auto',
    language: 'auto'
  })
  
  
  // Memoize the setRecentUserMessageIds function to prevent infinite loops
  const handleSetRecentUserMessageIds = useCallback((ids: Set<string>) => {
    setRecentUserMessageIds(ids)
  }, [])
  
  // Media parameter change handlers
  const handleImageParameterChange = useCallback((key: keyof ImageParameters, value: any) => {
    setImageParameters(prev => ({ ...prev, [key]: value }))
  }, [])
  
  const handleVideoParameterChange = useCallback((key: keyof VideoParameters, value: any) => {
    setVideoParameters(prev => applyVideoParameterChange(prev, key, value))
  }, [])
  
  const handleAudioParameterChange = useCallback((key: keyof AudioParameters, value: AudioParameters[keyof AudioParameters]) => {
    setAudioParameters(prev => ({ ...prev, [key]: value }))
  }, [])
  
  
  const scroll = useMessageScroll(activeRobotInstance, setIsStepIndicatorExpanded)
  const { messagesEndRef, messagesContainerRef, bottomContainerRef, bottomPadding, scrollToBottom, scrollToBottomImmediateIfStuck, scrollToBottomImmediateRef, jumpToLatestLogs, showJumpToLatest } = scroll

  // Handle message sent - capture from the live ref before the composer is cleared
  const handleMessageSent = useCallback((sent: boolean) => {
    if (sent) {
      const typed = messageRef.current
      if (typed) setLastUserMessage(typed)
      scrollToBottom()
    } else {
      setLastUserMessage('')
    }
    onMessageSent?.(sent)
  }, [onMessageSent, scrollToBottom])

  // Ref to store the reset function to avoid circular dependency
  const resetMessageSentStateRef = useRef<(() => void) | null>(null)

  // Handle new instance creation - defined before hook initialization
  const handleNewInstanceCreated = useCallback(async (instanceId: string, shouldNavigate: boolean = true) => {
    
    // Clear the temporary user message since we now have a real instance
    setLastUserMessage('')
    
    // Select the authenticated address before refreshing the list; an async list
    // refresh must not redirect the user back after they switch conversations.
    if (shouldNavigate) await refreshRobots()
    
    if (shouldNavigate) {
      // Navigate to the new instance (original behavior)
      const params = new URLSearchParams(searchParams.toString())
      params.set('instance', instanceId)
      router.push(`/robots?${params.toString()}`)
      
      // Reset message sent state AFTER navigation to avoid visual refresh
      // Use setTimeout to ensure this happens after the navigation is complete
      setTimeout(() => {
        if (resetMessageSentStateRef.current) {
          resetMessageSentStateRef.current()
        }
      }, 100)
    } else {
      // New behavior: just refresh robots, let parent component handle tab conversion
      
      // Notify parent component to convert the tab immediately
      onNewInstanceCreated?.(instanceId)
      void refreshRobots()
      
      // Reset message sent state immediately since we're not navigating
      setTimeout(() => {
        if (resetMessageSentStateRef.current) {
          resetMessageSentStateRef.current()
        }
      }, 100)
    }
  }, [refreshRobots, searchParams, router, onNewInstanceCreated])

  const clearNewMakinaThinkingRef = useRef<(() => void) | null>(null)
  const addOptimisticUserMessageRef = useRef<((
    message: string,
    extraDetails?: Record<string, unknown>
  ) => void | (() => void)) | null>(null)
  const instanceLogsRef = useRef<InstanceLog[]>([])
  const reloadPendingWorkRef = useRef<() => void>(() => {})
  const queueOccupied = useRef(false)

  const {
    isStartingRobot,
    setIsStartingRobot,
    queuedMessageRef,
    startTimeoutRef,
    startInstancePolling
  } = useRobotInstance({
    onClearNewMakinaThinking: () => clearNewMakinaThinkingRef.current?.(),
    onScrollToBottom: scrollToBottom
  })

  const {
    isSendingMessage,
    turnStatus,
    setIsSendingMessage,
    isWaitingForResponse,
    isNewMakinaThinking,
    hasMessageBeenSent,
    waitingForMessageId,
    handleSendMessage,
    clearThinkingState,
    setNewMakinaThinking,
    clearNewMakinaThinking,
    setThinkingStateWithTimeout,
    resetMessageSentState
  } = useMessageSending({
    actor: user?.id, selectedConversationId, beginCanvasTurn, onCanvasReply, effort,
    hostScreen: assistantPane && (beginCanvasTurn ? supportsCanvasAsk({ selectedActivity, connectorSelection, connector, activeRobotInstance })
      : supportsWorkspaceShortcuts({ selectedActivity, skillSelection, connectorSelection, connector, activeRobotInstance }))
      ? hostScreen : undefined,
    connector,
    createCanvasInstance, createConnectorInstance,
    activeRobotInstance,
    selectedActivity,
    selectedContext,
    skillSelection,
    messageRef,
    logsRef: instanceLogsRef,
    onMessageSent: handleMessageSent,
    onClearMessage: clearMessage,
    onScrollToBottom: scrollToBottom,
    onNewInstanceCreated: handleNewInstanceCreated,
    startInstancePolling,
    onAddOptimisticMessage: (message: string, extraDetails?: Record<string, unknown>) => addOptimisticUserMessageRef.current?.(message, extraDetails || {
      status: 'running',
      request_type: selectedActivity,
      context: selectedContext,
    }),
    onPendingEnqueued: () => reloadPendingWorkRef.current(),
    queueOccupied: () => queueOccupied.current,
    imageParameters,
    videoParameters,
    audioParameters
  })

  const {
    logs,
    isLoadingLogs,
    historyFailure,
    isRetryingHistory,
    isLoadingMore, loadMoreFailed,
    hasMoreLogs,
    collapsedSystemMessages,
    collapsedToolDetails,
    expandedToolGroups,
    loadInstanceLogs,
    loadMoreLogs,
    addOptimisticUserMessage,
    patchLogDetails, confirmCompletion,
    toggleSystemMessageCollapse,
    toggleAllSystemMessages,
    toggleToolDetails,
    toggleToolGroup,
    toggleAllToolDetails
  } = useInstanceLogs({
    activeRobotInstance,
    waitingForMessageId,
    onScrollToBottom: scrollToBottom,
    onScrollToBottomImmediate: scrollToBottomImmediateIfStuck,
    onResponseReceived: clearThinkingState,
    onHistoryChange,
    currentSiteId: currentSite?.id
  })

  instanceLogsRef.current = logs

  // Update the ref with the real function
  useEffect(() => {
    clearNewMakinaThinkingRef.current = clearNewMakinaThinking
  }, [clearNewMakinaThinking])

  // Store addOptimisticUserMessage in ref so it can be accessed from useMessageSending
  useEffect(() => {
    addOptimisticUserMessageRef.current = addOptimisticUserMessage
  }, [addOptimisticUserMessage])

  useTurnLogRecovery(logs, turnStatus, user?.id, currentSite?.id, activeRobotInstance?.id, loadInstanceLogs, confirmCompletion)
  // Store resetMessageSentState in ref so it can be accessed from handleNewInstanceCreated
  useEffect(() => {
    resetMessageSentStateRef.current = resetMessageSentState
  }, [resetMessageSentState])

  const {
    steps,
    instancePlans,
    completedPlans,
    isLoadingPlans,
    loadInstancePlans,
    getCurrentStep,
    areAllStepsCompleted,
    createUnifiedTimeline
  } = useInstancePlans({
    activeRobotInstance
  })

  const {
    requirementStatuses,
    loadStatuses: loadRequirementStatuses
  } = useRequirementStatus(activeRobotInstance)

  const latestRequirementStatus = requirementStatuses.length > 0 ? requirementStatuses[requirementStatuses.length - 1] : null
  const rawRequirements = latestRequirementStatus?.requirements
  const sourceBacklog = (activeRobotInstance as any)?.requirement_backlog ||
    (Array.isArray(rawRequirements) ? rawRequirements[0]?.backlog : rawRequirements?.backlog)

  const {
    requirementBacklog,
    isEditBacklogModalOpen,
    editBacklogTitle,
    setEditBacklogTitle,
    openEditBacklogModal,
    closeEditBacklogModal,
    saveBacklogItem,
  } = useBacklogManagement({
    activeRobotInstance,
    requirementIdFromStatus:
      latestRequirementStatus?.requirement_id ||
      (Array.isArray(rawRequirements) ? rawRequirements[0]?.id : rawRequirements?.id),
    sourceBacklog,
  })

  const {
    isEditModalOpen,
    editingStep,
    editTitle,
    editDescription,
    setEditTitle,
    setEditDescription,
    openEditModal,
    closeEditModal,
    saveStep,
    deleteStep,
    toggleStepStatus,
    cancelPlan,
    canEditOrDeleteStep,
    addStep,
    isEditPlanModalOpen,
    editPlanTitle,
    editPlanDescription,
    setEditPlanTitle,
    setEditPlanDescription,
    openEditPlanModal,
    closeEditPlanModal,
    savePlan
  } = useStepManagement({
    activeRobotInstance,
    steps,
    instancePlans,
    onPlanCancelled: loadInstancePlans,
    onSetSteps: () => {}
  })

  const { assets, deleteAsset, uploads = [], uploadFiles } = useInstanceAssets({
    instanceId: activeRobotInstance?.id, siteId: currentSite?.id, viewerId: user?.id,
    onUploadStart: () => setIsStepIndicatorExpanded(true),
  })

  const isInstanceStarting = !!(activeRobotInstance && ['starting','pending','initializing'].includes((activeRobotInstance as any).status))
  const isInstanceRunning = !!(activeRobotInstance && ['running','active'].includes((activeRobotInstance as any).status))
  const isInstancePausedOrUninstantiated = !!(activeRobotInstance && ['paused','pending'].includes((activeRobotInstance as any).status))

  const { runningUserLog, cancelWorkflow, isCancelling } = useRunningWorkflow({
    logs,
    instanceId: activeRobotInstance?.id,
    patchLogDetails,
    toast,
  })

  const { pendingWork, removePending, editPending, sendNow, sendingId, reloadPendingWork, refreshQueue } =
    usePendingWork(activeRobotInstance?.id, currentSite?.id, user?.id, loadInstanceLogs)
  React.useLayoutEffect(() => {
    reloadPendingWorkRef.current = reloadPendingWork
    queueOccupied.current = pendingWork.length > 0
  }, [pendingWork, reloadPendingWork])

  // Sync selectedActivity to URL params for explorer view control
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (selectedActivity === 'robot' && params.get('activity') !== 'robot') {
      params.set('activity', 'robot')
      router.replace(`/robots?${params.toString()}`, { scroll: false })
    } else if (selectedActivity !== 'robot' && params.get('activity') === 'robot') {
      params.delete('activity')
      router.replace(`/robots?${params.toString()}`, { scroll: false })
    }
  }, [selectedActivity, router])

  useExternalMessageEvents(setMessage, handleSendMessage, assistantPane || connectorSelection.manualOnly)

  // Reattach scroll and composer observers when the failure notice gives way to history.
  const { handleScroll, loadEarlier } = useMessageScrollEffects({ ...scroll, activeRobotInstance, isLoadingLogs: isLoadingLogs || !!historyFailure,
    isLoadingPlans, isLoadingMore, logs, hasMoreLogs, loadMoreLogs })

  // Calculate if chat is empty
  const shouldShowNewMakina = !activeRobotInstance || !activeRobotInstance.id || (activeRobotInstance.status === 'pending' && logs.length === 0)
  const isEmptyNewMakina = shouldShowNewMakina && !hasMessageBeenSent && !lastUserMessage && !isNewMakinaThinking
  
  const { sortedTimeline, processedTimeline, lastProcessGroupId } = buildMessageTimeline(logs, completedPlans, instancePlans, steps, areAllStepsCompleted)

  // Explorer is empty only if there's no timeline (instance running or not doesn't matter for the chat state)
  const isEmptyExplorer = !shouldShowNewMakina && sortedTimeline.length === 0
  const isEmpty = isEmptyNewMakina || isEmptyExplorer

  const allStepsCompleted = areAllStepsCompleted()
  const showFloatingPlanAppendix =
    uploads.length > 0 || assets.length > 0 || (steps.length > 0 && !allStepsCompleted)
  const showPinnedRunningBubble = Boolean(runningUserLog && showJumpToLatest)
    
  let backlogHasItems = false;
  if (requirementBacklog) {
    if (typeof requirementBacklog === 'string') backlogHasItems = requirementBacklog.length > 10;
    else backlogHasItems = !!requirementBacklog.items && requirementBacklog.items.length > 0;
  }
  const showFloatingBacklog = backlogHasItems;

  return {
    viewerId: user?.id, canvasReplies, effort,
    turnStatus: { phase: turnStatus.check?.phase,
      foundInstance: !activeRobotInstance?.id ? turnStatus.check?.foundInstance : undefined },
    className, activeRobotInstance, isBrowserVisible, hasTopHeaderSpace, skillSelection, connector, connectorSelection,
    setSkillSelection, isDarkMode, message, setMessage, handleMessageChange,
    textareaRef, userProfile, selectedContext, setSelectedContext, selectedActivity,
    setSelectedActivity, isStepIndicatorExpanded, setIsStepIndicatorExpanded, isBacklogIndicatorExpanded, setIsBacklogIndicatorExpanded,
    isEditPendingModalOpen, setIsEditPendingModalOpen, editPendingId, setEditPendingId, editPendingMessage,
    setEditPendingMessage, lastUserMessage, imageParameters, videoParameters, audioParameters,
    handleImageParameterChange, handleVideoParameterChange, handleAudioParameterChange, messagesEndRef, messagesContainerRef,
    bottomContainerRef, bottomPadding, jumpToLatestLogs, showJumpToLatest, isStartingRobot,
    isWaitingForResponse, isNewMakinaThinking, hasMessageBeenSent, handleSendMessage, isLoadingLogs,
    historyFailure, isRetryingHistory, loadInstanceLogs,
    isLoadingMore, hasMoreLogs, loadMoreFailed, loadEarlier, collapsedSystemMessages, collapsedToolDetails, expandedToolGroups, toggleSystemMessageCollapse,
    toggleToolDetails, toggleToolGroup, steps, instancePlans, getCurrentStep,
    latestRequirementStatus, requirementBacklog, isEditBacklogModalOpen, editBacklogTitle, setEditBacklogTitle,
    openEditBacklogModal, closeEditBacklogModal, saveBacklogItem, isEditModalOpen, editTitle,
    editDescription, setEditTitle, setEditDescription, openEditModal, closeEditModal,
    saveStep, deleteStep, toggleStepStatus,
    cancelPlan, canEditOrDeleteStep, isEditPlanModalOpen, editPlanTitle, editPlanDescription,
    setEditPlanTitle, setEditPlanDescription, openEditPlanModal, closeEditPlanModal, savePlan,
    assets, deleteAsset, uploads, uploadFiles, isInstanceStarting, isInstanceRunning, runningUserLog,
    cancelWorkflow, isCancelling, pendingWork, removePending, editPending,
    sendNow, sendingId, refreshQueue, handleScroll, shouldShowNewMakina, processedTimeline,
    lastProcessGroupId, isEmpty, allStepsCompleted, showFloatingPlanAppendix, showPinnedRunningBubble,
    showFloatingBacklog,
  }
}
