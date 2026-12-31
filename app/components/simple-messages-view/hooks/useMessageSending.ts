import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react'
import { useSite } from '@/app/context/SiteContext'
import { useToast } from '@/app/components/ui/use-toast'
import { sendAssistantMessage, sendRobotMessage } from './message-send-handlers'
import { findRunningUserLog } from './useRunningWorkflow'
import { shouldQueueCommand } from './command-queue'
import { snapshotAskHost } from './assistant-message-context'
import { queueDraft } from './queue-draft'
import { hasQueueReceipt, queueDraftKey } from './queue-receipt'
import type { PreparedContext } from './pending-work'
import { createRequestId } from './send-message-reliability'
import { isRobotConnectorId } from '@/lib/navigation/robot-connector-hint'
import { createMentionDelivery } from './deliver-instance-mentions'
import type { MentionRecipient } from '../components/member-mention-draft'
import type { UseMessageSendingProps } from './message-sending-types'
import { selectedDesktop } from '../desktop'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import { useTurnStatus } from './use-turn-status'
import { forgetTurn, hostFingerprint, matchesDraft, rememberTurn, turnScope } from './pending-turn-storage'

type Submission = {
  desktopGrant?: string
  reasoningEffort?: import('@/lib/robots/ask-effort').ReasoningEffort
  messageToSend: string; activity: string; requestId: string; retry: boolean
  hostScreen?: HostScreenContext; onAccepted: () => void
  onBusyNotStarted?: (prepared: PreparedContext) => void
}

export const useMessageSending = ({
  actor, selectedConversationId, hostScreen, beginCanvasTurn, onCanvasReply, connector, createCanvasInstance, createConnectorInstance, activeRobotInstance,
  selectedActivity, selectedContext, skillSelection, effort, messageRef, logsRef, onMessageSent, onClearMessage,
  onScrollToBottom, onNewInstanceCreated, startInstancePolling, onAddOptimisticMessage, onPendingEnqueued, queueOccupied,
  imageParameters, videoParameters, audioParameters,
}: UseMessageSendingProps) => {
  const [isSendingMessage, setIsSendingMessage] = useState(false)
  const [isWaitingForResponse, setIsWaitingForResponse] = useState(false)
  const [isNewMakinaThinking, setIsNewMakinaThinking] = useState(false)
  const [hasMessageBeenSent, setHasMessageBeenSent] = useState(false)
  const [waitingForMessageId, setWaitingForMessageId] = useState<string | null>(null)
  const thinkingTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const activeRequestIdRef = useRef<string | null>(null)
  const sendingLockRef = useRef(false)
  const sendingMessageRef = useRef<string | null>(null)
  const loadingInstanceIdRef = useRef<string | null>(null)
  const draftDestinationRef = useRef<{ scope: string; id: string } | null>(null)
  const { currentSite } = useSite()
  const { toast } = useToast()
  const siteId = currentSite?.id
  const host = useMemo(() => snapshotAskHost(selectedActivity, hostScreen, !!connector), [selectedActivity, hostScreen, connector])
  const sendScope = turnScope(actor, siteId, activeRobotInstance?.id)
  const turnStatus = useTurnStatus(sendScope, actor, siteId, activeRobotInstance?.id)
  const { check: tracked, start: trackTurn, observe, finishStream, clear: clearTurn } = turnStatus
  useEffect(() => {
    // Admission may have been lost on reload. Clear only the original draft, never a new edit.
    if (tracked && ['running', 'completed', 'paused'].includes(tracked.phase) && messageRef.current &&
      matchesDraft(tracked.turn, messageRef.current.trim(), selectedActivity) &&
      tracked.turn.hostFingerprint === hostFingerprint(tracked.turn.requestId, host)) onClearMessage?.()
  }, [tracked, messageRef, selectedActivity, host, onClearMessage])
  const sendScopeRef = useRef<string | null>(sendScope)
  // A view can leave and return to the same scope while an authenticated read is pending.
  const viewEpoch = useRef(0)
  useLayoutEffect(() => {
    viewEpoch.current++
    sendScopeRef.current = sendScope
    return () => { sendScopeRef.current = null }
  }, [sendScope, selectedConversationId])

  const clearThinkingState = useCallback(() => {
    const currentInstanceId = activeRobotInstance?.id
    if (loadingInstanceIdRef.current !== null && loadingInstanceIdRef.current !== currentInstanceId) {
      return
    }

    setIsWaitingForResponse(false)
    setIsSendingMessage(false)
    setWaitingForMessageId(null)
    loadingInstanceIdRef.current = null

    if (thinkingTimeoutRef.current) {
      clearTimeout(thinkingTimeoutRef.current)
      thinkingTimeoutRef.current = null
    }
  }, [activeRobotInstance?.id])

  const setNewMakinaThinking = useCallback(() => {
    loadingInstanceIdRef.current = null
    setIsNewMakinaThinking(true)
  }, [])

  const clearNewMakinaThinking = useCallback(() => {
    if (loadingInstanceIdRef.current !== null && activeRobotInstance?.id) {
      return
    }

    setIsNewMakinaThinking(false)
    setIsSendingMessage(false)
    loadingInstanceIdRef.current = null
  }, [activeRobotInstance?.id])

  const setThinkingStateWithTimeout = useCallback(() => {
    const currentInstanceId = activeRobotInstance?.id
    if (!currentInstanceId) return

    loadingInstanceIdRef.current = currentInstanceId
    setIsWaitingForResponse(true)
    setWaitingForMessageId(`pending-${Date.now()}`)

    if (thinkingTimeoutRef.current) {
      clearTimeout(thinkingTimeoutRef.current)
    }

    thinkingTimeoutRef.current = setTimeout(() => {
      if (selectedActivity !== 'robot' && sendingLockRef.current) return // Assistant owns its terminal state.
      if (loadingInstanceIdRef.current === currentInstanceId) {
        clearThinkingState()
        loadingInstanceIdRef.current = null
      }
    }, 5 * 60 * 1000)
  }, [activeRobotInstance?.id, clearThinkingState, selectedActivity])

  const handleAssistantMessage = useCallback(async ({ desktopGrant, messageToSend, activity, reasoningEffort, hostScreen: host, onAccepted, requestId, retry, onBusyNotStarted }: Submission) => {
    if (!siteId) return
    const epoch = viewEpoch.current
    const isCurrentSend = () => viewEpoch.current === epoch && sendScopeRef.current === sendScope &&
      activeRequestIdRef.current === requestId
    let destination = activeRobotInstance
    let createdInstanceId: string | undefined
    let firstCanvasInstance: string | undefined
    if ((connector?.id || createCanvasInstance) && !destination?.id) {
      const cached = draftDestinationRef.current
      const id = cached?.scope === sendScope ? cached.id : await (createCanvasInstance ?? createConnectorInstance)?.()
      if (!isCurrentSend()) return false
      if (!isRobotConnectorId(id)) {
        toast({ title: createCanvasInstance ? 'Canvas request not sent' : 'Connector request not sent', description: 'Could not start the conversation. Try again.' })
        clearNewMakinaThinking()
        return false
      }
      createdInstanceId = id
      draftDestinationRef.current = { scope: sendScope, id }
      if (connector && reasoningEffort) await effort?.savePlaceholder(id, reasoningEffort)
      if (!isCurrentSend()) return false
      destination = { id }
    }
    let accepted = false, unconfirmed = false, paused = false
    const turn = { scope: sendScope, actor, siteId, instanceId: destination?.id, requestId, message: messageToSend, activity,
      reasoningEffort, hostFingerprint: hostFingerprint(requestId, host) }
    let remembered = false
    const success = await sendAssistantMessage({
      actor, desktopGrant, hostScreen: host, connectorIdHint: connector?.id, onBusyNotStarted, reasoningEffort,
      onEffortSupport: effort?.reportSupport,
      beginCanvasTurn: host && beginCanvasTurn,
      onCanvasReply: reply => {
        // The receiver independently checks actor/site and the addressed instance. A
        // new tab may have already resolved to its admitted row while the SSE was open.
        onCanvasReply?.(reply)
        if (!destination?.id && isCurrentSend()) firstCanvasInstance = reply.instanceId
      },
      canSend: requestActor => {
        if (!isCurrentSend() || (actor && actor !== requestActor)) return false
        // The client runs this guard after authentication, immediately before dispatch.
        if (!remembered) { rememberTurn(turn); trackTurn(turn); remembered = true }
        return true
      },
      messageToSend, siteId, selectedActivity: activity, selectedContext, skillSelection,
      activeRobotInstance: destination, imageParameters, videoParameters, audioParameters,
      toast: (notice) => { if (isCurrentSend()) toast(notice) },
      isTurnCompleted: userLogId => Boolean(actor && destination?.id && logsRef?.current.some(log =>
        log.instance_id === destination.id && log.site_id === siteId && log.user_id === actor &&
        log.trusted_user_action === true && log.details?.prompt_source === 'assistant_route' && (!userLogId || log.id === userLogId) &&
        log.log_type === 'user_action' && !log.details?.temp_message &&
        log.details?.request_id === requestId && log.details?.status === 'completed',
      )),
      onAccepted: () => {
        if (accepted) return
        accepted = true
        if (!isCurrentSend()) return
        observe(turn.requestId, Date.now())
        onAccepted()
      },
      onUnconfirmed: () => { unconfirmed = true },
      onTurnStatus: (status, originalInstance, userLogId) => {
        paused = status === 'paused'
        if (isCurrentSend()) observe(turn.requestId, Date.now(), status, originalInstance, userLogId)
      },
      requestId,
    })
    // A rejected retry says nothing about whether the original was admitted.
    if (retry && !success && !accepted && !paused) unconfirmed = true
    if (remembered && !unconfirmed && isCurrentSend()) forgetTurn(turn)
    if (!isCurrentSend()) return success
    if (unconfirmed) trackTurn(turn)
    else if (success) finishStream(turn)
    else if (!paused) clearTurn(turn.requestId)
    clearThinkingState()
    clearNewMakinaThinking()
    if (firstCanvasInstance) onNewInstanceCreated?.(firstCanvasInstance, false)
    else if (createdInstanceId && (success || accepted || unconfirmed)) {
      draftDestinationRef.current = null
      onNewInstanceCreated?.(createdInstanceId, false)
    }
    return unconfirmed ? null : success
  }, [
    siteId, connector?.id, createCanvasInstance, createConnectorInstance, beginCanvasTurn, onCanvasReply,
    onNewInstanceCreated, selectedContext, skillSelection, effort,
    activeRobotInstance, imageParameters, videoParameters, audioParameters, logsRef,
    actor, trackTurn, observe, finishStream, clearTurn,
    toast,
    clearThinkingState,
    clearNewMakinaThinking,
    sendScope,
  ])

  const handleRobotMessage = useCallback(async (messageToSend: string, requestId: string) => {
    if (!siteId) return
    const epoch = viewEpoch.current
    return sendRobotMessage({
      requestId,
      canSend: () => viewEpoch.current === epoch && sendScopeRef.current === sendScope && activeRequestIdRef.current === requestId,
      messageToSend,
      siteId,
      selectedContext,
      activeRobotInstance,
      toast,
      setThinkingStateWithTimeout,
      setNewMakinaThinking,
      clearThinkingState,
      clearNewMakinaThinking,
      onMessageSent,
      onNewInstanceCreated,
      startInstancePolling,
    })
  }, [
    siteId,
    selectedContext,
    activeRobotInstance,
    toast,
    setThinkingStateWithTimeout,
    setNewMakinaThinking,
    clearThinkingState,
    clearNewMakinaThinking,
    onMessageSent,
    onNewInstanceCreated,
    startInstancePolling,
    sendScope,
  ])

  const dispatchPreparedMessage = useCallback(async (submission: Submission) => {
    const { requestId, messageToSend, activity } = submission
    activeRequestIdRef.current = requestId
    sendingLockRef.current = true
    sendingMessageRef.current = messageToSend
    setIsSendingMessage(true)

    // Keep the send lock until the bounded request settles, not just SSE headers.
    try {
      if (activity === 'robot') {
        return await handleRobotMessage(messageToSend, requestId)
      } else {
        return await handleAssistantMessage(submission)
      }
    } finally {
      if (activeRequestIdRef.current === requestId) {
        sendingLockRef.current = false
        sendingMessageRef.current = null
        setIsSendingMessage(false)
        activeRequestIdRef.current = null
      }
    }
  }, [handleRobotMessage, handleAssistantMessage])

  const handleSendMessage = useCallback(async (onAccepted?: () => void, recipients: MentionRecipient[] = [], manual = false) => {
    const currentMessage = typeof messageRef.current === 'string' ? messageRef.current : ''
    if (!currentMessage.trim() || !siteId) return
    if (createCanvasInstance && (!manual || selectedActivity !== 'ask' || !host || connector)) return
    if (selectedConversationId && selectedConversationId !== 'new' && selectedConversationId !== activeRobotInstance?.id) {
      toast({ title: 'Conversation unavailable', description: 'Wait for the selected conversation to load before sending.' }); return
    }

    const epoch = viewEpoch.current
    const isCurrent = () => epoch === viewEpoch.current && sendScopeRef.current === sendScope
    const messageToSend = currentMessage.trim()
    const retry = manual && !(connector && !activeRobotInstance?.id) && turnStatus.retryForDraft(messageToSend, selectedActivity, host)
    if (!retry && selectedActivity === 'ask' && effort?.saving) return
    const reasoningEffort = selectedActivity !== 'ask' || host || beginCanvasTurn ? undefined
      : retry ? retry.reasoningEffort : effort?.supported === false ? undefined : effort?.value
    if (!retry && turnStatus.guardDraft(messageToSend, selectedActivity)) return
    // Assistant drafts stay visible until success; a second click must not queue
    // the unchanged in-flight message as an unintended replay.
    if (sendingLockRef.current && sendingMessageRef.current === messageToSend) return
    if (selectedActivity !== 'robot' && skillSelection.skill_mode === 'required' && skillSelection.skill_slugs.length === 0) {
      toast({ title: 'Select a skill', description: 'Choose at least one required skill before sending.', variant: 'destructive' })
      return
    }
    // A failed preflight can leave an optimistic row, but it is not a running workflow.
    const durableLogs = (logsRef?.current || []).filter(log => !log.details?.temp_message)
    const pendingTurn = !retry && turnStatus.check && ['waiting', 'running', 'unknown', 'unconfirmed'].includes(turnStatus.check.phase)
    const awaitingAssistant = selectedActivity !== 'robot' && (isWaitingForResponse || isNewMakinaThinking)
    const unresolved = hasQueueReceipt(queueDraftKey(actor, siteId, activeRobotInstance?.id, selectedActivity, messageToSend))
    const isBusy = shouldQueueCommand(Boolean(findRunningUserLog(durableLogs)) || sendingLockRef.current || isSendingMessage ||
      Boolean(activeRobotInstance?.id && (pendingTurn || awaitingAssistant || unresolved || queueOccupied?.())))

    if (retry && isBusy) return // Never queue a retry as a new command.
    const desktopGrant = selectedDesktop(actor, siteId, activeRobotInstance?.id)
    if (desktopGrant && (!manual || retry || isBusy || host || connector || recipients.length || selectedActivity !== 'ask' ||
        skillSelection.skill_mode !== 'auto' || Object.values(selectedContext ?? {}).some(v => Array.isArray(v) ? v.length : !!v))) {
      toast({ title: 'Desktop request not sent', description: 'Send a fresh Ask without attachments, selected context or queued work.' })
      return
    }
    if (beginCanvasTurn && host?.key === 'canvasEditor' && (retry || isBusy)) {
      toast({ title: 'Canvas request not sent', description: 'Check the previous turn and send a new Ask when the editor is ready. Editor selections cannot be queued or replayed.' })
      return
    }
    if (connector && (!connector.id || (!activeRobotInstance?.id && !createConnectorInstance) || selectedActivity !== 'ask' || isBusy)) {
      toast({ title: 'Connector request not sent', description: !connector.id ? (connector.notice ?? 'This connector link is unavailable.') :
        'Use Ask in a ready conversation. Connector selections cannot be queued or sent to another activity.' })
      return
    }

    if (!activeRobotInstance?.id && (isBusy || awaitingAssistant)) {
      toast({ title: 'Assistant status unconfirmed', description: 'Wait for this conversation to confirm the previous result before sending another message.' })
      return
    }

    const enqueue = async (prepared?: PreparedContext) => {
      if (!activeRobotInstance?.id || !isCurrent()) return
      if (recipients.length) {
        toast({ title: 'Wait to send mentions', description: 'Mentions cannot be queued. Send this draft when the current task finishes.' })
        return
      }
      if (selectedActivity !== 'robot' && skillSelection.skill_mode === 'required') {
        toast({ title: 'Wait to send', description: 'Required skills cannot be attached to queued commands. Wait for the current task to finish.', variant: 'destructive' })
        return
      }
      const queued = await queueDraft({
        actor, siteId, instanceId: activeRobotInstance.id, activity: selectedActivity, message: messageToSend, prepared,
        hostScreen: host, selectedContext, imageParameters, videoParameters, audioParameters, reasoningEffort,
      }, isCurrent)
      if (!isCurrent()) return
      if (!queued) {
        toast({
          title: prepared ? 'Assistant is busy' : 'Error',
          description: 'Could not confirm the queued command. Check the queue before trying again.',
          variant: 'destructive',
        })
        return
      }
      if (messageRef.current === currentMessage) onClearMessage?.()
      onPendingEnqueued?.()
    }
    if (isBusy) return enqueue()

    // Follow the new turn in the same commit as its preview, not after admission.
    onScrollToBottom?.()
    turnStatus.clear()
    const requestId = retry ? retry.requestId : createRequestId()
    const deliverMentions = createMentionDelivery(siteId, activeRobotInstance?.id, requestId, recipients)
    const removeOptimisticMessage = activeRobotInstance && !retry ? onAddOptimisticMessage?.(messageToSend, {
      id: `optimistic-${requestId}`,
      status: selectedActivity === 'robot' ? 'running' : 'sending',
      request_type: selectedActivity,
      context: selectedContext,
      ...(selectedActivity !== 'robot' ? { request_id: requestId } : {}),
    }) : undefined

    if (!activeRobotInstance) {
      setNewMakinaThinking()
      setHasMessageBeenSent(true)
      onMessageSent?.(true)
    } else {
      setThinkingStateWithTimeout()
      if (selectedActivity !== 'robot') setWaitingForMessageId(requestId)
    }

    if (selectedActivity === 'robot' && !recipients.length) onClearMessage?.()

    let wasAccepted = false
    let refusedDraft: PreparedContext | undefined
    const canQueueRefusal = !desktopGrant && manual && actor && activeRobotInstance?.id && !retry && !connector && !beginCanvasTurn &&
      !recipients.length && skillSelection.skill_mode === 'auto'
    try {
      const success = await dispatchPreparedMessage({
        desktopGrant, messageToSend, activity: selectedActivity, hostScreen: host, requestId, retry: !!retry, reasoningEffort,
        onBusyNotStarted: canQueueRefusal ? prepared => { refusedDraft = prepared } : undefined,
        onAccepted: () => {
          wasAccepted = true
          void deliverMentions()
          // Acceptance confirms the send, even though the assistant is still working.
          if (isCurrent()) {
            if (messageRef.current === currentMessage) onClearMessage?.()
            onAccepted?.()
          }
        },
      })
      if (success) void deliverMentions()
      if (success === false && !wasAccepted) removeOptimisticMessage?.()
      if (!isCurrent()) return
      if (success === false && !wasAccepted && refusedDraft) return enqueue(refusedDraft)
      if ((selectedActivity !== 'robot' || recipients.length) && success && !wasAccepted && messageRef.current === currentMessage) {
        onClearMessage?.()
      }
      if (success === false && !wasAccepted && !activeRobotInstance) {
        setHasMessageBeenSent(false)
        onMessageSent?.(false)
      }
    } catch (error) {
      if (!wasAccepted) removeOptimisticMessage?.()
      if (!isCurrent()) return
      console.error('Error sending message:', error)
      toast({ title: 'Error', description: 'The message could not be sent. Please try again.', variant: 'destructive' })
      if (!activeRobotInstance) {
        if (!wasAccepted) {
          setHasMessageBeenSent(false)
          onMessageSent?.(false)
        }
        clearNewMakinaThinking()
      } else {
        clearThinkingState()
      }
    }
  }, [
    siteId,
    actor, host, beginCanvasTurn, selectedConversationId, createCanvasInstance,
    turnStatus,
    isSendingMessage,
    connector,
    createConnectorInstance,
    isWaitingForResponse,
    isNewMakinaThinking,
    activeRobotInstance,
    selectedActivity,
    selectedContext,
    skillSelection, effort,
    imageParameters,
    videoParameters,
    audioParameters,
    logsRef,
    toast,
    onClearMessage,
    onScrollToBottom,
    setNewMakinaThinking,
    onMessageSent,
    onAddOptimisticMessage,
    onPendingEnqueued, queueOccupied,
    setThinkingStateWithTimeout,
    clearNewMakinaThinking,
    clearThinkingState,
    dispatchPreparedMessage,
    messageRef,
    sendScope,
  ])

  const resetMessageSentState = useCallback(() => {
    setHasMessageBeenSent(false)
  }, [])

  useEffect(() => {
    const currentInstanceId = activeRobotInstance?.id || null
    if (!activeRobotInstance || (loadingInstanceIdRef.current !== null && loadingInstanceIdRef.current !== currentInstanceId)) {
      if (!activeRobotInstance) setHasMessageBeenSent(false)
      setIsWaitingForResponse(false)
      setWaitingForMessageId(null)
      setIsNewMakinaThinking(false)
      setIsSendingMessage(false)
      sendingLockRef.current = false

      if (thinkingTimeoutRef.current) {
        clearTimeout(thinkingTimeoutRef.current)
        thinkingTimeoutRef.current = null
      }
    }
    loadingInstanceIdRef.current = currentInstanceId
  }, [activeRobotInstance, activeRobotInstance?.id])

  return {
    turnStatus,
    isSendingMessage,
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
  }
}
