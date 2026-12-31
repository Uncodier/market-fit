"use client"

import { useState } from 'react'
import { cn } from "@/lib/utils"

import { MessagesSkeleton } from "@/app/components/skeletons/messages-skeleton"
import { Button } from '@/app/components/ui/button'
import { SimpleMessagesView, type ConversationRow, type SimpleMessagesViewProps } from './conversation'
import { ConversationSurface } from './components/ConversationSurface'
import { supportsCanvasAsk, supportsWorkspaceShortcuts } from '../screen-assistant/workspace-shortcut-mode'
import { NewInstanceButton } from '../screen-assistant/NewInstanceButton'
import { Loader } from '@/app/components/ui/icons'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { markdownComponents } from './utils/markdownComponents'
import type { WorkspaceMessagesViewProps } from './types'

import { EmptyStatePrompts } from './components/EmptyStatePrompts'
import { MessageInput } from './components/MessageInput'
import { DesktopPicker } from './desktop'

import { MessageItem } from './components/MessageItem'
import { ProcessGroupItem } from './components/ProcessGroupItem'
import { CompletedPlanCard } from './components/CompletedPlanCard'
import { StepIndicator } from './components/StepIndicator'
import { BacklogIndicator } from './components/BacklogIndicator'
import { RequirementStatusCard } from './components/RequirementStatusCard'

import { StepCompletedItem } from './components/StepCompletedItem'
import { ArtifactShownItem } from './components/ArtifactShownItem'
import { StandaloneExecutionItem } from './components/StandaloneExecutionItem'
import { OriginalTurnNotice } from './components/OriginalTurnNotice'
import { UserWorkflowMeta } from './components/UserWorkflowMeta'
import { CommandQueueBar } from './components/CommandQueueBar'

import { isProcessGroupLive, isStepCompletedLog } from './group-timeline-process'
import { isCurrentActivity } from './requirement-activity'
import { getTimelineLogId } from './message-timeline'
import { useSimpleMessagesView } from "./use-simple-messages-view"
import { MessageEditDialogs } from "./MessageEditDialogs"
import { visibleCanvasTimeline, withCanvasReplies } from './canvas-reply-rows'

const historyFailureMessages = {
  timeout: 'Loading the conversation timed out.',
  unavailable: 'Could not load the conversation history.',
  denied: 'You do not have access to this conversation.',
}

function dateLabel(timestamp: string) {
  return new Date(timestamp).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

function workspaceRows(model: ReturnType<typeof useSimpleMessagesView>, liveProcessGroupId?: string): ConversationRow[] {
  if (model.shouldShowNewMakina) {
    if (!model.hasMessageBeenSent || !model.lastUserMessage) return []
    return [{ id: 'pending-user', kind: 'user', name: model.userProfile?.name, avatar: model.userProfile?.avatar_url,
      time: new Date().toLocaleTimeString(), isDarkMode: model.isDarkMode,
      content: <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>{model.lastUserMessage}</ReactMarkdown> }]
  }
  const { isDarkMode, isBrowserVisible, openEditPlanModal } = model
  const processedTimeline = visibleCanvasTimeline(model.processedTimeline, model.canvasReplies)
  return processedTimeline.flatMap((item, index) => {
    const timelineItemId = item.type === 'process_group' ? item.data.groupId
      : item.type === 'log' ? getTimelineLogId(item.data) : item.data.id
    let content
    if (item.type === 'process_group') {
      const group = item.data
      const live = group.requirementActivity
        ? index === processedTimeline.length - 1 && isCurrentActivity(group.requirementActivity, model.latestRequirementStatus?.requirements)
        : group.groupId === liveProcessGroupId
      content = <ProcessGroupItem key={group.groupId} group={group} isDarkMode={isDarkMode} selectedInstanceId={model.activeRobotInstance?.id}
        isExpanded={model.expandedToolGroups.has(group.groupId)} isLive={live}
        onToggleExpand={model.toggleToolGroup} collapsedToolDetails={model.collapsedToolDetails}
        onToggleToolDetails={model.toggleToolDetails} isBrowserVisible={isBrowserVisible} onEditPlan={openEditPlanModal} />
    } else if (item.type === 'log') {
      const log = item.data
      const isArtifact = (log.tool_name || log.toolName)?.toLowerCase() === 'show_artifact'
      if (isArtifact && log.log_type === 'tool_result') return [] // The tool call already shows this artifact.
      if (log.details_deferred) {
        content = <StandaloneExecutionItem key={log.id} log={log} selectedInstanceId={model.activeRobotInstance?.id}
          isDarkMode={isDarkMode} isBrowserVisible={isBrowserVisible} />
      } else if (isStepCompletedLog(log)) {
        content = <StepCompletedItem key={log.id} log={log} isDarkMode={isDarkMode} />
      } else if (isArtifact) {
        content = <ArtifactShownItem key={log.id} log={log} isDarkMode={isDarkMode} isBrowserVisible={isBrowserVisible} />
      } else {
        content = <MessageItem key={timelineItemId} log={log} isDarkMode={isDarkMode}
          collapsedSystemMessages={model.collapsedSystemMessages} onToggleSystemMessageCollapse={model.toggleSystemMessageCollapse}
          isBrowserVisible={isBrowserVisible} onCancelWorkflow={model.cancelWorkflow} isCancellingWorkflow={model.isCancelling} />
      }
    } else if (item.type === 'completed_plan') {
      content = <CompletedPlanCard key={`plan-${item.data.id}`} plan={item.data} onEditPlan={openEditPlanModal} />
    } else {
      return []
    }

    const date = dateLabel(item.timestamp)
    const before = (index === 0 || date !== dateLabel(processedTimeline[index - 1].timestamp)) && (
      <div key={`date-${date}-${index}`} className="flex justify-center my-6">
        <span className="text-xs font-medium text-muted-foreground/60 bg-muted/50 px-3 py-1 rounded-full uppercase tracking-wider">
          {date}
        </span>
      </div>
    )
    return [{ id: `${item.type}-${timelineItemId}`, before, content }]
  })
}

export function WorkspaceMessagesView(props: WorkspaceMessagesViewProps) {
  const [creatingInstance, setCreatingInstance] = useState(false)
  const model = useSimpleMessagesView(props)
  const {
    className, activeRobotInstance, isBrowserVisible, hasTopHeaderSpace, skillSelection, setSkillSelection,
    message, setMessage, handleMessageChange, textareaRef, selectedContext,
    setSelectedContext, selectedActivity, setSelectedActivity, isStepIndicatorExpanded, setIsStepIndicatorExpanded,
    isBacklogIndicatorExpanded, setIsBacklogIndicatorExpanded, setIsEditPendingModalOpen, setEditPendingId,
    setEditPendingMessage, imageParameters, videoParameters, audioParameters,
    handleImageParameterChange, handleVideoParameterChange, handleAudioParameterChange, messagesEndRef,
    messagesContainerRef, bottomContainerRef, bottomPadding, jumpToLatestLogs, showJumpToLatest,
    isStartingRobot, isWaitingForResponse, isNewMakinaThinking, handleSendMessage,
    isLoadingLogs, isLoadingMore, steps, instancePlans, getCurrentStep, latestRequirementStatus, requirementBacklog,
    openEditBacklogModal, openEditModal, deleteStep, toggleStepStatus, cancelPlan, canEditOrDeleteStep,
    openEditPlanModal, assets, deleteAsset, isInstanceStarting, isInstanceRunning, runningUserLog,
    cancelWorkflow, isCancelling, pendingWork, removePending, sendNow, sendingId, handleScroll,
    processedTimeline, lastProcessGroupId, isEmpty, allStepsCompleted,
    showFloatingPlanAppendix, showPinnedRunningBubble, showFloatingBacklog,
  } = model
  if (model.historyFailure) {
    return (
      <ConversationSurface presentation="workspace" className={className} footer={null}>
        <div className="flex min-h-full flex-col items-center justify-center gap-3 p-4 text-center">
          <p role="alert" className="text-sm">{historyFailureMessages[model.historyFailure]}</p>
          {model.historyFailure !== 'denied' && (
            <Button type="button" variant="outline" size="sm" disabled={model.isRetryingHistory}
              onClick={() => void model.loadInstanceLogs()}>
              Retry loading conversation
            </Button>
          )}
        </div>
      </ConversationSurface>
    )
  }

  // A newer send must not inherit the activity indicator of an earlier turn.
  const latestUserActionIndex = processedTimeline.reduce((latest, item, index) =>
    item.type === 'log' && item.data.log_type === 'user_action' && item.data.details?.status !== 'queued'
      ? index : latest, -1)
  const liveProcessGroupId = (isInstanceRunning || isInstanceStarting)
    ? processedTimeline.find((item, index) =>
      item.type === 'process_group' && !item.data.requirementActivity && item.data.groupId === lastProcessGroupId
      && index > latestUserActionIndex && isProcessGroupLive(item.data))?.data.groupId
    : undefined
  const { phase, foundInstance } = model.turnStatus
  const centered = isEmpty && !props.assistantPane
  const ordinaryAsk = supportsWorkspaceShortcuts(model)
  const receivesCanvasSelection = props.hostScreen?.key === 'canvasEditor' && props.beginCanvasTurn && supportsCanvasAsk(model)
  const allowPlanGuidance = ordinaryAsk && !props.assistantPane && !isInstanceRunning && !isInstanceStarting &&
    !isWaitingForResponse && !isNewMakinaThinking && !['waiting', 'running', 'unknown', 'unconfirmed'].includes(phase ?? '')
  const actions = ordinaryAsk ? props.suggestedActions : undefined
  if (isLoadingLogs) {
    return (
      <MessagesSkeleton
        presentation={props.assistantPane ? 'embedded' : 'standalone'}
        showComposerSkeleton={false}
        hasTopHeaderSpace={hasTopHeaderSpace}
        className={cn("flex flex-col w-full min-w-0 h-full min-h-0", className, !className?.includes('absolute') && "relative")}
        isBrowserVisible={isBrowserVisible}
      />
    )
  }

  const beforeRows = <>
    {props.conversationContext}
    {props.assistantPane && isEmpty && !receivesCanvasSelection && <p className="text-xs text-muted-foreground">
      {ordinaryAsk && props.hostScreen ? `Asking from ${props.hostScreen.title}. Robots knows the screen, not its selection or filters.`
        : 'This Ask does not receive the page’s selection or filters. Include the item or date range you want to look up.'}
    </p>}
    {model.connector?.notice && <p role="status" className="rounded border p-3 text-sm">{model.connector.notice}</p>}
    {latestRequirementStatus?.stage === 'blocked' && <RequirementStatusCard status={latestRequirementStatus} />}
    {/* At the top there may be no further scroll event, even with more history. */}
    {model.hasMoreLogs && <div className="flex justify-center" aria-live="polite">
      <Button type="button" variant="ghost" size="sm" disabled={isLoadingMore} onClick={model.loadEarlier}>
        {isLoadingMore && <Loader aria-hidden className="mr-2 h-4 w-4 animate-spin" />}
        {isLoadingMore ? 'Loading earlier messages…' : model.loadMoreFailed ? 'Retry loading earlier messages' : 'Load earlier messages'}
      </Button>
    </div>}
  </>
  const beforeInput = <>
    {!props.assistantPane && selectedActivity === 'ask' && !model.connector && !latestRequirementStatus &&
      activeRobotInstance?.id && activeRobotInstance.site_id && model.viewerId && (
        <DesktopPicker key={`${model.viewerId}:${activeRobotInstance.site_id}:${activeRobotInstance.id}`}
          userId={model.viewerId} siteId={activeRobotInstance.site_id} instanceId={activeRobotInstance.id} />
      )}
    {/* Floating Backlog Indicator - Expandable */}
    {showFloatingBacklog && requirementBacklog && (
      <div className="w-full relative pointer-events-auto">
        <BacklogIndicator
          backlog={requirementBacklog}
          expanded={isBacklogIndicatorExpanded}
          onToggleExpanded={() => setIsBacklogIndicatorExpanded(!isBacklogIndicatorExpanded)}
          onEditItem={openEditBacklogModal}
          requirementStatus={latestRequirementStatus?.stage}
        />
      </div>
    )}
    {/* Floating Step Indicator - Expandable */}
    {showFloatingPlanAppendix && (
      <div className="w-full relative pointer-events-auto">
        <StepIndicator
          allowAskGuidance={allowPlanGuidance}
          steps={steps}
          instancePlans={instancePlans}
          currentStep={getCurrentStep()}
          allCompleted={allStepsCompleted}
          expanded={isStepIndicatorExpanded}
          onToggleExpanded={() => setIsStepIndicatorExpanded(!isStepIndicatorExpanded)}
          onCancelPlan={cancelPlan}
          onEditPlan={openEditPlanModal}
          onEditStep={openEditModal}
          onDeleteStep={deleteStep}
          onToggleStepStatus={toggleStepStatus}
          canEditOrDeleteStep={canEditOrDeleteStep}
          assets={assets}
          uploads={model.uploads}
          onDeleteAsset={deleteAsset}
          isBrowserVisible={isBrowserVisible}
        />
      </div>
    )}
    <CommandQueueBar
      items={pendingWork}
      onRemove={removePending}
      onEdit={(item) => {
        setEditPendingId(item.id)
        setEditPendingMessage(item.message)
        setIsEditPendingModalOpen(true)
      }}
      onSendNow={sendNow}
      onRefresh={model.refreshQueue}
      sendingId={sendingId}
    />
    {showPinnedRunningBubble && runningUserLog && (
      <div className="w-full relative pointer-events-auto">
        <div className="mx-auto max-w-[800px] rounded-2xl border border-border/80 bg-background/95 px-4 py-3 shadow-sm">
          <p className="text-sm text-foreground line-clamp-2 break-words">{runningUserLog.message}</p>
          <UserWorkflowMeta
            log={runningUserLog}
            onCancel={cancelWorkflow}
            isCancelling={isCancelling}
          />
        </div>
      </div>
    )}
  </>
  const input = <MessageInput
    effort={model.effort}
    onAttachFiles={model.uploadFiles}
    isUploading={model.uploads?.length > 0}
    assistantPane={props.assistantPane}
    viewerId={model.viewerId}
    connectorSelector={{ scope: model.connectorSelection.scope, canSelect: model.connectorSelection.canSelect,
      selectedId: model.connectorSelection.selectedId, selectedName: model.connector?.name, selectedToolkit: model.connector?.toolkit,
      onChange: model.connectorSelection.selectConnector }}
    skillSelection={skillSelection}
    onSkillSelectionChange={setSkillSelection}
    message={message}
    selectedActivity={selectedActivity}
    selectedContext={selectedContext}
    onMessageChange={setMessage}
    handleMessageChange={handleMessageChange}
    onActivityChange={setSelectedActivity}
    onContextChange={setSelectedContext}
    onSubmit={(release, recipients) => handleSendMessage(release, recipients, true)}
    disabled={isStartingRobot || creatingInstance}
    placeholder={activeRobotInstance && (pendingWork.length > 0 || runningUserLog || isWaitingForResponse || (phase && ['waiting', 'running', 'unknown', 'unconfirmed'].includes(phase)))
      ? 'Queued until the current command finishes...' : isStartingRobot ? 'Starting agent...' : 'How can I help you today?'}
    textareaRef={textareaRef}
    imageParameters={imageParameters}
    videoParameters={videoParameters}
    audioParameters={audioParameters}
    onImageParameterChange={handleImageParameterChange}
    onVideoParameterChange={handleVideoParameterChange}
    onAudioParameterChange={handleAudioParameterChange}
    activeRobotInstance={activeRobotInstance}
    isBrowserVisible={isBrowserVisible}
    placeholderSuggestions={centered ? actions?.map(action => action.label) : undefined}
    isEmptyState={centered}
  />
  const pickPrompt = (prompt: string) => {
    if (isStartingRobot || creatingInstance) return
    if (!(textareaRef.current?.value ?? message)) setMessage(prompt)
    textareaRef.current?.focus()
  }
  const modelProps: SimpleMessagesViewProps = {
    presentation: 'workspace', pane: props.assistantPane, className, empty: isEmpty, hasTopHeaderSpace,
    expanded: isStepIndicatorExpanded || isBacklogIndicatorExpanded,
    historyKey: activeRobotInstance?.id,
    listRef: messagesContainerRef, onScroll: handleScroll, endRef: messagesEndRef, composerRef: bottomContainerRef, bottomPadding,
    rows: withCanvasReplies(workspaceRows(model, liveProcessGroupId), model.canvasReplies, activeRobotInstance?.id), beforeRows,
    afterRows: <OriginalTurnNotice phase={phase} foundInstance={foundInstance} />,
    // The current process displays its own activity; only use the fallback until it takes over.
    thinkingLabel: (isWaitingForResponse || isNewMakinaThinking || phase === 'running') && !liveProcessGroupId ? 'Thinking' : undefined,
    latest: { visible: showJumpToLatest, onClick: jumpToLatestLogs },
    shortcuts: { actions, guide: props.guide, disabled: isStartingRobot || creatingInstance, onPick: pickPrompt },
    beforeInput, input,
    afterInput: centered && !!actions?.length && (
      <div className="w-full animate-in fade-in duration-500 delay-300 mx-auto max-w-[800px] overflow-hidden">
        <EmptyStatePrompts actions={actions} disabled={isStartingRobot || creatingInstance || !!message} onSelectPrompt={pickPrompt} />
      </div>
    ),
    extra: <>
      <MessageEditDialogs {...model} />
      {props.assistantPane && props.startInstance && <NewInstanceButton start={props.startInstance} onCreatingChange={setCreatingInstance}
        disabled={isStartingRobot || isWaitingForResponse || isNewMakinaThinking || phase === 'running' || phase === 'unknown'}
        hasDraft={() => !!(textareaRef.current?.value ?? message).trim()} />}
    </>,
  }
  return <SimpleMessagesView {...modelProps} />
}
