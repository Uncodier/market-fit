import { createClient } from '@/lib/supabase/client'
import { postDesktop } from '../desktop'
import { effortField, type ReasoningEffort } from '@/lib/robots/ask-effort'
import { contextService, type SelectedContextIds } from '@/app/services/context-service'
import { getSystemPromptForActivity } from '../utils'
import { prepareAssistantContext, type MessageContextOptions } from './assistant-message-context'
import { type SkillSelection } from '../components/SkillSelector'
import { withTimeout } from '@/app/services/request-timeout'
import { INTERACTIVE_READ_TIMEOUT_MS } from '@/lib/http/interactive-read-policy'
import type { OnStreamAccepted } from '@/app/services/api-event-stream'
import { validate as isUuid } from 'uuid'
import { resourceContext } from '@/lib/canvas/ask-resource'
import { canvasReply, type CanvasChatHost, type CanvasReply } from '@/app/robots/canvas-chat-context'
import { verifyPausedReplay } from './original-assistant-action'
import { assistantAdmissionNotification, assistantUnconfirmedNotification, getAssistantAdmissionFailure, isAssistantPaused, isAssistantResultUnconfirmed } from './assistant-admission-error'
import {
  persistUserActionLog,
  markRobotInstanceErrorIfUnanswered,
  postWithRetry,
  createRequestId,
} from './send-message-reliability'

type ToastFn = (opts: { title: string; description: string; variant?: 'default' | 'destructive' }) => void

// Error telemetry must never delay the error shown to the person sending.
function recordSendFailure(params: Parameters<typeof markRobotInstanceErrorIfUnanswered>[0]) {
  void Promise.resolve().then(() => markRobotInstanceErrorIfUnanswered(params)).catch(() => {
    console.warn('Could not record the failed send.')
  })
}

export async function sendAssistantMessage(params: MessageContextOptions & {
  desktopGrant?: string
  beginCanvasTurn?: () => CanvasChatHost
  onCanvasReply?: (reply: CanvasReply) => void
  connectorIdHint?: string
  reasoningEffort?: ReasoningEffort
  onEffortSupport?: (supported: boolean) => void
  actor?: string
  messageToSend: string
  selectedActivity: string
  skillSelection: SkillSelection
  activeRobotInstance?: { id?: string } | null
  toast: ToastFn
  onAccepted?: OnStreamAccepted
  onBusyNotStarted?: (prepared: Awaited<ReturnType<typeof prepareAssistantContext>>) => void
  onUnconfirmed?: () => void
  onTurnStatus?: (status: 'paused' | 'running' | 'unconfirmed', originalInstance?: string, userLogId?: string) => void
  isTurnCompleted?: (userLogId?: string) => boolean
  canSend?: (actor: string | null) => boolean
  requestId?: string
}): Promise<boolean> {
  const {
    messageToSend,
    siteId,
    selectedActivity,
    skillSelection,
    activeRobotInstance,
    imageParameters,
    videoParameters,
    audioParameters,
    toast,
    onAccepted,
  } = params

  const requestId = params.requestId ?? createRequestId()
  if (params.connectorIdHint && !activeRobotInstance?.id) {
    toast({ title: 'Connector request not sent', description: 'Could not start the conversation. Try again.' })
    return false
  }
  try {
    const effort = params.hostScreen || params.beginCanvasTurn ? {} : effortField(selectedActivity, params.reasoningEffort)
    const canvas = params.beginCanvasTurn?.()
    // Freeze objects and flush the draft before any async context lookup or admission.
    const hint = canvas ? await canvas.prepare() : undefined
    const prepared = await withTimeout(
      prepareAssistantContext(selectedActivity, params, params.connectorIdHint), INTERACTIVE_READ_TIMEOUT_MS,
      'Loading the selected context timed out. Please try again.',
    )
    const { context, expectedResults } = prepared

    const instanceId = activeRobotInstance?.id
    const requestPayload = {
      message: messageToSend,
      site_id: siteId,
      context: JSON.stringify(context),
      system_prompt: getSystemPromptForActivity(selectedActivity, {
        imageParameters,
        videoParameters,
        audioParameters,
      }),
      expected_results_amount: expectedResults,
      request_id: requestId,
      // The authenticated API owns durable user logs, including persistence failures.
      client_persisted: false,
      ...(hint && { resource_context: resourceContext(hint) }),
      activity: selectedActivity,
      ...effort,
      skill_mode: skillSelection.skill_mode,
      skill_slugs: skillSelection.skill_slugs,
      ...(instanceId && { instance_id: instanceId }),
      ...(instanceId && params.connectorIdHint && { connector_id_hint: params.connectorIdHint }),
    }

    let admitted: { instanceId: string; userLogId: string } | undefined
    let accepted = false
    const options: import('./send-message-reliability').PostWithRetryOptions = {
      onEffortSupport: selectedActivity === 'ask' ? params.onEffortSupport : undefined,
      instanceId,
      message: messageToSend,
      requestId,
      onAccepted: onAccepted || params.onCanvasReply || canvas ? address => {
        if (accepted) {
          // A second admission cannot redirect a private answer to a different action.
          if (address?.instanceId !== admitted?.instanceId || address?.userLogId !== admitted?.userLogId) admitted = undefined
          return
        }
        accepted = true
        if (address && isUuid(address.instanceId) && isUuid(address.userLogId) && (!instanceId || address.instanceId === instanceId)) admitted = address
        if (admitted) onAccepted?.(admitted)
        else onAccepted?.()
      } : undefined,
      canSend: canvas ? actor => canvas.current(hint) && (params.canSend?.(actor) ?? true) : params.canSend,
    }
    const response = params.desktopGrant ? await postDesktop(params.desktopGrant, params.actor, requestPayload, options)
      : await postWithRetry('/api/robots/instance/assistant', requestPayload, options)

    // A replay acknowledgement identifies the original action; it is not a
    // second SSE stream, a new workflow start, or a copy of a historical answer.
    if (response.status === 202) {
      const receipt = response.data
      if (!response.success || receipt?.code !== 'ASSISTANT_REQUEST_RECORDED' || receipt.replayed !== true ||
          !isUuid(receipt.instance_id) || !isUuid(receipt.user_log_id) || (instanceId && receipt.instance_id !== instanceId.toLowerCase()) ||
          (receipt.action_status === 'paused' && !await verifyPausedReplay({ actor: params.actor, siteId, requestId, instanceId }, receipt))) {
        params.onUnconfirmed?.()
        params.onTurnStatus?.('unconfirmed')
        if (!params.onTurnStatus) toast(assistantUnconfirmedNotification())
        return false
      }
      onAccepted?.()
      if (receipt.action_status === 'paused') {
        params.onTurnStatus?.('paused', receipt.instance_id)
        if (!params.onTurnStatus) toast({ title: 'Assistant paused', description: 'The original turn was paused. No new execution was started.' })
        return false
      }
      if (!['completed', 'failed', 'stopped', 'cancelled'].includes(response.data.action_status) && params.onUnconfirmed) {
        params.onUnconfirmed()
        return false
      }
      toast({ title: 'Message already recorded', description: 'Check the original turn for its result. No new execution was started.' })
      return false
    }
    if (response.success) {
      const reply = canvasReply(response.data, requestId, admitted, hint)
      if ((response.data?.resource_outcome != null || response.data?.resource_private === true || response.data?.resource_receipt != null) && !reply) {
        params.onUnconfirmed?.(); params.onTurnStatus?.('unconfirmed')
        if (!params.onTurnStatus) toast(assistantUnconfirmedNotification())
        return false
      }
      if (reply) {
        if (reply.receipt) canvas?.receive?.(reply.receipt)
        params.onCanvasReply?.(reply)
      }
      return true
    }

    const admissionFailure = getAssistantAdmissionFailure(response)
    if (admissionFailure) {
      // Never convert a replay, ambiguous refusal or interrupted stream into a new execution.
      if (!accepted && admissionFailure === 'busy' && response.status === 409 && response.execution_started === false &&
        (response.error?.code === 'ASSISTANT_EXECUTION_BUSY' || response.error?.code === 'PLAN_EXECUTION_BUSY') && params.onBusyNotStarted) {
        params.onBusyNotStarted(prepared)
        return false
      }
      toast(assistantAdmissionNotification(admissionFailure))
      return false
    }

    if (isAssistantPaused(response)) {
      params.onTurnStatus?.('paused')
      // The timeline owns persisted notices and completed evidence summaries.
      // Do not present the same message again as an error toast or log.
      const inTimeline = ['ASSISTANT_INTERRUPTED_PAUSED', 'ASSISTANT_EVIDENCE_DELIVERED', 'INSUFFICIENT_CREDITS'].includes(response.error?.code ?? '') ||
        (response.execution_status === 'paused' && response.error?.code === 'ASSISTANT_PRIVATE_CONTEXT_UNAVAILABLE')
      if ((!inTimeline || !instanceId || !params.onTurnStatus) && !params.isTurnCompleted?.()) {
        toast({ title: 'Assistant paused', description: response.error?.message || 'This turn paused before completion.' })
      }
      return false
    }
    if (response.execution_status === 'continuing' || response.error?.code === 'ASSISTANT_WORKFLOW_CONTINUING') {
      if (params.isTurnCompleted?.()) return true
      params.onTurnStatus?.('running')
      params.onUnconfirmed?.() // Keep the original receipt, never post a second request.
      if (!params.onUnconfirmed && !params.onTurnStatus) toast(assistantUnconfirmedNotification('ASSISTANT_WORKFLOW_CONTINUING'))
      return false
    }

    const code = response.error?.code
    if (code === 'CANVAS_UNCONFIRMED' && response.execution_started !== false) {
      params.onUnconfirmed?.()
      params.onTurnStatus?.('unconfirmed')
      toast({ title: 'Canvas status unconfirmed', description: response.error?.message || 'Check the original turn.' })
      return false
    }
    if (code === 'ASSISTANT_WORKFLOW_CANCELLED' || code === 'ASSISTANT_WORKFLOW_SUPERSEDED') {
      // These describe this execution, not the state of the instance or of a replacement run.
      toast(code === 'ASSISTANT_WORKFLOW_CANCELLED'
        ? { title: 'Execution cancelled', description: 'This execution was cancelled.' }
        : { title: 'Execution superseded', description: 'This execution no longer owns the turn.' })
      return false
    }

    if (isAssistantResultUnconfirmed(response)) {
      if (response.execution_status === 'unconfirmed' || response.error?.code === 'ASSISTANT_WORKFLOW_FAILED') {
        if (response.user_log_id && params.isTurnCompleted?.(response.user_log_id)) return true
        params.onTurnStatus?.('unconfirmed', undefined, response.user_log_id)
      } else if (params.isTurnCompleted?.()) return true
      params.onUnconfirmed?.()
      if (!params.onUnconfirmed) toast(assistantUnconfirmedNotification(response.error?.code))
      return false
    }

    toast({ title: 'Error', description: response.error?.message || 'The assistant request failed. Please try again.', variant: 'destructive' })
    if (instanceId && response.execution_started !== false && response.status !== 400 && response.retryable !== false) {
      recordSendFailure({
        instanceId,
        siteId,
        errorMessage: response.error?.message || 'Assistant request failed',
        message: messageToSend,
        requestId,
      })
    }
    return false
  } catch (error) {
    // The dialog belongs to the parent editor, not this frame's DOM realm.
    if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError' &&
      'message' in error && error.message === 'Transcription cancelled.') return false
    console.error('Error sending assistant message:', error)
    toast({ title: 'Error', description: error instanceof Error ? error.message : 'The assistant request failed. Please try again.', variant: 'destructive' })
    return false
  }
}

export async function sendRobotMessage(params: {
  requestId?: string
  canSend?: () => boolean
  messageToSend: string
  siteId: string
  selectedContext: SelectedContextIds
  activeRobotInstance?: { id?: string; status?: string } | null
  toast: ToastFn
  setThinkingStateWithTimeout: () => void
  setNewMakinaThinking: () => void
  clearThinkingState: () => void
  clearNewMakinaThinking: () => void
  onMessageSent?: (hasMessageBeenSent: boolean) => void
  onNewInstanceCreated?: (instanceId: string, shouldNavigate?: boolean) => void
  startInstancePolling?: (activityName: string, instanceId?: string, shouldAutoNavigate?: boolean) => Promise<void>
}): Promise<boolean> {
  const {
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
  } = params

  const requestId = params.requestId ?? createRequestId()
  try {
    const supabase = createClient()
    const { data: { user } } = await withTimeout<{ data: { user: { id: string } | null } }>(
      supabase.auth.getUser(), 30_000, 'Checking your session timed out. Please try again.',
    )
    if (params.canSend?.() === false) return false
    const contextData = await withTimeout(contextService.getContextData(selectedContext, siteId), INTERACTIVE_READ_TIMEOUT_MS, 'Loading the selected context timed out. Please try again.')
    if (params.canSend?.() === false) return false
    const robotContext = {
      ...selectedContext,
      record_diagrams: contextData.records
        .filter((record) => record.diagram)
        .map((record) => ({
          record_id: record.id,
          diagram: record.diagram,
        })),
      record_context_omitted_ids: contextData.recordContextOmittedIds,
    }
    let response

    if (activeRobotInstance?.id) {
      const isRobotRunning = ['running', 'active'].includes(activeRobotInstance.status || '')
      if (!isRobotRunning) {
        setThinkingStateWithTimeout()
        onMessageSent?.(true)
      }

      const promptPayload = {
        instance_id: activeRobotInstance.id,
        message: messageToSend,
        step_status: 'in_progress',
        site_id: siteId,
        context: JSON.stringify(robotContext),
        activity: 'robot',
        request_id: requestId,
        client_persisted: false,
      }

      const persisted = await withTimeout(persistUserActionLog({
        instanceId: activeRobotInstance.id,
        siteId,
        userId: user?.id,
        message: messageToSend,
        requestId,
        activity: 'robot',
      }), 5000, 'Saving the message timed out.').catch(() => null)
      promptPayload.client_persisted = Boolean(persisted?.id)
      if (params.canSend?.() === false) return false
      response = await postWithRetry('/api/workflow/promptRobot', promptPayload, {
        instanceId: activeRobotInstance.id,
        message: messageToSend,
        requestId,
        canSend: params.canSend,
      })
    } else {
      setNewMakinaThinking()
      response = await postWithRetry('/api/workflow/startRobot', {
        site_id: siteId,
        user_id: user?.id,
        activity: 'robot',
        message: messageToSend,
        context: JSON.stringify(robotContext),
        request_id: requestId,
      }, { canSend: params.canSend })
    }

    if (params.canSend?.() === false) return false
    if (response.success) {
      if (activeRobotInstance?.id) {
        const isRobotRunning = ['running', 'active'].includes(activeRobotInstance.status || '')
        if (!isRobotRunning) {
          startInstancePolling?.('robot', activeRobotInstance.id, true)
        }
      } else if (response.data?.instance_id) {
        clearNewMakinaThinking()
        onNewInstanceCreated?.(response.data.instance_id, false)
        startInstancePolling?.('robot', response.data.instance_id, false)
      }
      return true
    }

    clearThinkingState()
    clearNewMakinaThinking()
    if (response.error?.code === 'ROBOT_DISPATCH_UNCONFIRMED') {
      toast({ title: 'Workflow status not confirmed', description: response.error.message })
      return false
    }
    toast({ title: 'Error', description: response.error?.message || 'Failed to start robot workflow. Please try again.', variant: 'destructive' })
    if (activeRobotInstance?.id && response.retryable !== false) {
      recordSendFailure({
        instanceId: activeRobotInstance.id,
        siteId,
        userId: user?.id,
        errorMessage: response.error?.message || 'Failed to start robot workflow',
        message: messageToSend,
        requestId,
      })
    }
  } catch (error) {
    console.error('Error starting robot workflow:', error)
    if (params.canSend?.() === false) return false
    clearThinkingState()
    clearNewMakinaThinking()
    toast({
      title: 'Error',
      description: error instanceof Error ? error.message : 'Failed to start robot workflow. Please try again.',
      variant: 'destructive',
    })
  }
  return false
}
