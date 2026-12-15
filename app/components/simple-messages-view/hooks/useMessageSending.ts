import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { useSite } from '@/app/context/SiteContext'
import { useToast } from '@/app/components/ui/use-toast'
import { sendAssistantMessage, sendRobotMessage } from './message-send-handlers'
import { findRunningUserLog } from './useRunningWorkflow'
import { shouldQueueCommand } from './command-queue'
import { buildPendingWorkPayload, enqueuePendingWork } from './pending-work'
import { createRequestId } from './send-message-reliability'
import { isRobotConnectorId } from '@/lib/navigation/robot-connector-hint'
import { createMentionDelivery } from './deliver-instance-mentions'
import type { MentionRecipient } from '../components/member-mention-draft'
import type { UseMessageSendingProps } from './message-sending-types'
import { useTurnStatus } from './use-turn-status'
import { bindTurnInstance, forgetTurn, matchesDraft, rememberTurn, turnScope } from './pending-turn-storage'

export const useMessageSending = ({
  actor,
  connector,
  createConnectorInstance,
  activeRobotInstance,
  selectedActivity,
  selectedContext,
  skillSelection,
  messageRef,
  logsRef,
  onMessageSent,
  onClearMessage,
  onScrollToBottom,
  onNewInstanceCreated,
  onAssistantInstanceAdmitted,
  startInstancePolling,
  onAddOptimisticMessage,
  onPendingEnqueued,
  imageParameters,
  videoParameters,
  audioParameters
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
  const draftConnectorInstanceRef = useRef<{ scope: string; id: string } | null>(null)
  const { currentSite } = useSite()
  const { toast } = useToast()
  const siteId = currentSite?.id
  const sendScope = turnScope(actor, siteId, activeRobotInstance?.id)
  const turnStatus = useTurnStatus(sendScope, actor, siteId, activeRobotInstance?.id)
  const { check: tracked, start: trackTurn, observe, finishStream, clear: clearTurn } = turnStatus
  useEffect(() => {
    // Admission may have been lost on reload. Clear only the original draft, never a new edit.
    if (tracked && ['running', 'completed', 'paused'].includes(tracked.phase) && messageRef.current &&
      matchesDraft(tracked.turn, messageRef.current.trim(), selectedActivity)) onClearMessage?.()
  }, [tracked, messageRef, selectedActivity, onClearMessage])
  const sendScopeRef = useRef<string | null>(sendScope)
  // A view can leave and return to the same scope while an authenticated read is pending.
  const viewEpoch = useRef(0)
  useLayoutEffect(() => {
    viewEpoch.current++
    sendScopeRef.current = sendScope
    return () => { sendScopeRef.current = null }
  }, [sendScope])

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

  const handleAssistantMessage = useCallback(async (messageToSend: string, activity = selectedActivity, onAccepted?: () => void, requestId?: string, retry = false) => {
    if (!siteId) return
    const epoch = viewEpoch.current
    const isCurrentSend = () => viewEpoch.current === epoch && sendScopeRef.current === sendScope &&
      (!requestId || activeRequestIdRef.current === requestId)
    let destination = activeRobotInstance
    let createdInstanceId: string | undefined
    if (connector?.id && !destination?.id) {
      const cached = draftConnectorInstanceRef.current
      const id = cached?.scope === sendScope ? cached.id : await createConnectorInstance?.()
      if (!isCurrentSend()) return false
      if (!isRobotConnectorId(id)) {
        toast({ title: 'Connector request not sent', description: 'Could not start the conversation. Try again.' })
        clearNewMakinaThinking()
        return false
      }
      createdInstanceId = id
      draftConnectorInstanceRef.current = { scope: sendScope, id }
      destination = { id }
    }
    let accepted = false, unconfirmed = false, paused = false
    const turn = requestId ? { scope: sendScope, actor, siteId, instanceId: destination?.id, requestId, message: messageToSend, activity } : null
    let remembered = false
    const success = await sendAssistantMessage({
      actor, connectorIdHint: connector?.id,
      canSend: requestActor => {
        if (!isCurrentSend() || (actor && actor !== requestActor)) return false
        // The client runs this guard after authentication, immediately before dispatch.
        if (turn && !remembered) { rememberTurn(turn); trackTurn(turn); remembered = true }
        return true
      },
      messageToSend, siteId, selectedActivity: activity, selectedContext, skillSelection,
      activeRobotInstance: destination, imageParameters, videoParameters, audioParameters,
      toast: (notice) => { if (isCurrentSend()) toast(notice) },
      isTurnCompleted: userLogId => Boolean(actor && requestId && destination?.id && logsRef?.current.some(log =>
        log.instance_id === destination.id && log.site_id === siteId && log.user_id === actor &&
        log.trusted_user_action === true && log.details?.prompt_source === 'assistant_route' && (!userLogId || log.id === userLogId) &&
        log.log_type === 'user_action' && !log.details?.temp_message &&
        log.details?.request_id === requestId && log.details?.status === 'completed',
      )),
      onAccepted: address => {
        if (accepted) return
        accepted = true
        if (!isCurrentSend()) return
        if (turn) observe(turn.requestId, Date.now())
        onAccepted?.()
        // Hand the authenticated first send to the live timeline, not to the
        // most recently listed instance. A replay acknowledgement has no address here.
        if (address && !destination?.id && turn?.actor && remembered && onAssistantInstanceAdmitted) {
          bindTurnInstance(turn, address.instanceId)
          onAssistantInstanceAdmitted(address.instanceId)
        }
      },
      onUnconfirmed: () => { unconfirmed = true },
      onTurnStatus: (status, originalInstance, userLogId) => {
        paused = status === 'paused'
        if (turn && isCurrentSend()) observe(turn.requestId, Date.now(), status, originalInstance, userLogId)
      },
      requestId,
    })
    // A rejected retry says nothing about whether the original was admitted.
    if (retry && !success && !accepted && !paused) unconfirmed = true
    if (turn && remembered && !unconfirmed && isCurrentSend()) forgetTurn(turn)
    if (!isCurrentSend()) return success
    if (turn && unconfirmed) trackTurn(turn)
    else if (turn && success) finishStream(turn)
    else if (turn && !paused) clearTurn(turn.requestId)
    clearThinkingState()
    clearNewMakinaThinking()
    if (createdInstanceId && (success || accepted || unconfirmed)) {
      draftConnectorInstanceRef.current = null
      onNewInstanceCreated?.(createdInstanceId, false)
    }
    return unconfirmed ? null : success
  }, [
    siteId, selectedActivity, connector?.id, createConnectorInstance,
    onNewInstanceCreated, onAssistantInstanceAdmitted, selectedContext, skillSelection,
    activeRobotInstance, imageParameters, videoParameters, audioParameters, logsRef,
    actor, trackTurn, observe, finishStream, clearTurn,
    toast,
    clearThinkingState,
    clearNewMakinaThinking,
    sendScope,
  ])

  const handleRobotMessage = useCallback(async (messageToSend: string, requestId: string) => {
    if (!currentSite?.id) return
    return sendRobotMessage({
      requestId,
      messageToSend,
      siteId: currentSite.id,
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
    currentSite?.id,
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
  ])

  const handleRobotMessageRef = useRef(handleRobotMessage)
  const handleAssistantMessageRef = useRef(handleAssistantMessage)
  handleRobotMessageRef.current = handleRobotMessage
  handleAssistantMessageRef.current = handleAssistantMessage

  const dispatchPreparedMessage = useCallback(async (messageToSend: string, activity: string, onAccepted?: () => void, requestId = createRequestId(), retry = false) => {
    activeRequestIdRef.current = requestId
    sendingLockRef.current = true
    sendingMessageRef.current = messageToSend
    setIsSendingMessage(true)

    const safetyUnlockTimeout = activity === 'robot' ? setTimeout(() => {
      if (activeRequestIdRef.current === requestId) {
        sendingLockRef.current = false
        setIsSendingMessage(false)
        activeRequestIdRef.current = null
      }
    }, 35000) : undefined

    // Keep the send lock until the bounded request settles, not just SSE headers.
    try {
      if (activity === 'robot') {
        return await handleRobotMessageRef.current(messageToSend, requestId)
      } else {
        return await handleAssistantMessageRef.current(messageToSend, activity, onAccepted, requestId, retry)
      }
    } finally {
      clearTimeout(safetyUnlockTimeout)
      if (activeRequestIdRef.current === requestId) {
        sendingLockRef.current = false
        sendingMessageRef.current = null
        setIsSendingMessage(false)
        activeRequestIdRef.current = null
      }
    }
  }, [])

  const handleSendMessage = useCallback(async (onAccepted?: () => void, recipients: MentionRecipient[] = [], manual = false) => {
    const currentMessage = typeof messageRef.current === 'string' ? messageRef.current : ''
    if (!currentMessage.trim() || !currentSite?.id) return

    const messageToSend = currentMessage.trim()
    const retry = manual && !(connector && !activeRobotInstance?.id) && turnStatus.retryForDraft(messageToSend, selectedActivity)
    if (!retry && turnStatus.guardDraft(messageToSend, selectedActivity)) return
    // Assistant drafts stay visible until success; a second click must not queue
    // the unchanged in-flight message as an unintended replay.
    if (selectedActivity !== 'robot' && sendingLockRef.current && sendingMessageRef.current === messageToSend) return
    if (selectedActivity !== 'robot' && skillSelection.skill_mode === 'required' && skillSelection.skill_slugs.length === 0) {
      toast({ title: 'Select a skill', description: 'Choose at least one required skill before sending.', variant: 'destructive' })
      return
    }
    // A failed preflight can leave an optimistic row, but it is not a running workflow.
    const durableLogs = (logsRef?.current || []).filter(log => !log.details?.temp_message)
    const isBusy = shouldQueueCommand(Boolean(findRunningUserLog(durableLogs)) || sendingLockRef.current || isSendingMessage)

    if (retry && isBusy) return // Never queue a retry as a new command.
    if (connector && (!connector.id || (!activeRobotInstance?.id && !createConnectorInstance) || selectedActivity !== 'ask' || isBusy)) {
      toast({ title: 'Connector request not sent', description: !connector.id ? (connector.notice ?? 'This connector link is unavailable.') :
        'Use Ask in a ready conversation. Connector selections cannot be queued or sent to another activity.' })
      return
    }

    if (selectedActivity !== 'robot' && (isWaitingForResponse || isNewMakinaThinking) && !isBusy) {
      toast({ title: 'Assistant status unconfirmed', description: 'Wait for this conversation to confirm the previous result before sending another message.' })
      return
    }

    if (isBusy && activeRobotInstance?.id) {
      if (recipients.length) {
        toast({ title: 'Wait to send mentions', description: 'Mentions cannot be queued. Send this draft when the current task finishes.' })
        return
      }
      if (selectedActivity !== 'robot' && skillSelection.skill_mode === 'required') {
        toast({ title: 'Wait to send', description: 'Required skills cannot be attached to queued commands. Wait for the current task to finish.', variant: 'destructive' })
        return
      }
      const payload = await buildPendingWorkPayload({
        siteId: currentSite.id,
        activity: selectedActivity,
        selectedContext,
        imageParameters,
        videoParameters,
        audioParameters,
      })
      const queued = await enqueuePendingWork({
        instanceId: activeRobotInstance.id,
        siteId: currentSite.id,
        userId: payload.userId,
        message: messageToSend,
        activity: selectedActivity,
        context: payload.context,
        systemPrompt: payload.systemPrompt,
      })
      if (!queued) {
        toast({
          title: 'Error',
          description: 'Failed to save the pending command.',
          variant: 'destructive',
        })
        return
      }
      onClearMessage?.()
      onPendingEnqueued?.()
      return
    }

    if (sendingLockRef.current || isSendingMessage) return

    // Follow the new turn in the same commit as its preview, not after admission.
    onScrollToBottom?.()
    turnStatus.clear()
    const requestId = retry ? retry.requestId : createRequestId()
    const deliverMentions = createMentionDelivery(currentSite.id, activeRobotInstance?.id, requestId, recipients, names => {
      if (sendScopeRef.current === sendScope) toast({ title: 'Message sent',
        description: `We couldn’t confirm the mention notification for ${names.join(', ')}. No need to resend your message.` })
    })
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
    try {
      const success = await dispatchPreparedMessage(messageToSend, selectedActivity, () => {
        wasAccepted = true
        void deliverMentions()
        // Acceptance confirms the send, even though the assistant is still working.
        // Do not discard a draft replaced while the request was being admitted.
        if (sendScopeRef.current === sendScope) {
          if (messageRef.current === currentMessage) onClearMessage?.()
          onAccepted?.()
        }
      }, requestId, !!retry)
      if (success) void deliverMentions()
      if (success === false && !wasAccepted) removeOptimisticMessage?.()
      if (sendScopeRef.current !== sendScope) return
      if ((selectedActivity !== 'robot' || recipients.length) && success && !wasAccepted && messageRef.current === currentMessage) {
        onClearMessage?.()
      }
      if (success === false && !wasAccepted && !activeRobotInstance) {
        setHasMessageBeenSent(false)
        onMessageSent?.(false)
      }
    } catch (error) {
      if (!wasAccepted) removeOptimisticMessage?.()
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
    currentSite?.id,
    turnStatus,
    isSendingMessage,
    connector,
    createConnectorInstance,
    isWaitingForResponse,
    isNewMakinaThinking,
    activeRobotInstance,
    selectedActivity,
    selectedContext,
    skillSelection,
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
    onPendingEnqueued,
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

    if (loadingInstanceIdRef.current !== null && loadingInstanceIdRef.current !== currentInstanceId) {
      setIsWaitingForResponse(false)
      setWaitingForMessageId(null)
      setIsNewMakinaThinking(false)
      setIsSendingMessage(false)
      sendingLockRef.current = false
      loadingInstanceIdRef.current = null

      if (thinkingTimeoutRef.current) {
        clearTimeout(thinkingTimeoutRef.current)
        thinkingTimeoutRef.current = null
      }
    }

    if (currentInstanceId) {
      loadingInstanceIdRef.current = currentInstanceId
    }
  }, [activeRobotInstance?.id])

  useEffect(() => {
    if (!activeRobotInstance) {
      setHasMessageBeenSent(false)
      setIsWaitingForResponse(false)
      setWaitingForMessageId(null)
      setIsNewMakinaThinking(false)
      setIsSendingMessage(false)
      sendingLockRef.current = false
      loadingInstanceIdRef.current = null

      if (thinkingTimeoutRef.current) {
        clearTimeout(thinkingTimeoutRef.current)
        thinkingTimeoutRef.current = null
      }
    }
  }, [activeRobotInstance])

  return {
    turnStatus,
    isSendingMessage,
    setIsSendingMessage,
    isWaitingForResponse,
    isNewMakinaThinking,
    hasMessageBeenSent,
    waitingForMessageId,
    handleSendMessage,
    handleAssistantMessage,
    clearThinkingState,
    setNewMakinaThinking,
    clearNewMakinaThinking,
    setThinkingStateWithTimeout,
    resetMessageSentState
  }
}
