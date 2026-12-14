"use client"

import React, { useState } from 'react'
import { cn } from "@/lib/utils"

import { MessagesSkeleton } from "@/app/components/skeletons/messages-skeleton"
import { Button } from '@/app/components/ui/button'
import { ConversationUserMessage } from './components/ConversationMessages'
import { RobotsConversation } from './conversation'
import { AssistantShortcuts } from '../screen-assistant/AssistantShortcuts'
import { supportsWorkspaceShortcuts } from '../screen-assistant/workspace-shortcut-mode'
import { NewInstanceButton } from '../screen-assistant/NewInstanceButton'
import { JumpToLatest } from './components/JumpToLatest'
import { ThinkingIndicator } from './components/ThinkingIndicator'
import { ChevronRight, Loader } from "@/app/components/ui/icons"
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { markdownComponents } from './utils/markdownComponents'
import { SimpleMessagesViewProps } from './types'

import { EmptyStatePrompts } from './components/EmptyStatePrompts'
import { MessageInput } from './components/MessageInput'
import { FloatingComposer } from './components/FloatingComposer'

import { MessageItem } from './components/MessageItem'
import { ProcessGroupItem } from './components/ProcessGroupItem'
import { CompletedPlanCard } from './components/CompletedPlanCard'
import { StepIndicator } from './components/StepIndicator'
import { BacklogIndicator } from './components/BacklogIndicator'
import { RequirementStatusCard } from './components/RequirementStatusCard'

import { StepCompletedItem } from './components/StepCompletedItem'
import { ArtifactShownItem } from './components/ArtifactShownItem'
import { OriginalTurnNotice } from './components/OriginalTurnNotice'
import { UserWorkflowMeta } from './components/UserWorkflowMeta'
import { CommandQueueBar } from './components/CommandQueueBar'

import { isProcessGroupLive } from './group-timeline-process'
import { getTimelineLogId } from './message-timeline'
import { useSimpleMessagesView } from "./use-simple-messages-view"
import { MessageEditDialogs } from "./MessageEditDialogs"
import { EmbeddedMessagesView, type EmbeddedMessagesProps } from './embedded'

const historyFailureMessages = {
  timeout: 'Loading the conversation timed out.',
  unavailable: 'Could not load the conversation history.',
  denied: 'You do not have access to this conversation.',
}

export function SimpleMessagesView(props: SimpleMessagesViewProps | EmbeddedMessagesProps) {
  if ('presentation' in props && props.presentation === 'embedded') return <EmbeddedMessagesView {...props} />
  return <WorkspaceMessagesView {...props as SimpleMessagesViewProps} />
}

function WorkspaceMessagesView(props: SimpleMessagesViewProps) {
const [creatingInstance, setCreatingInstance] = useState(false)
const model = useSimpleMessagesView(props)
const { className, activeRobotInstance, isBrowserVisible, hasTopHeaderSpace, skillSelection, setSkillSelection, isDarkMode, message, setMessage, handleMessageChange, textareaRef, userProfile, selectedContext, setSelectedContext, selectedActivity, setSelectedActivity, isStepIndicatorExpanded, setIsStepIndicatorExpanded, isBacklogIndicatorExpanded, setIsBacklogIndicatorExpanded, setIsEditPendingModalOpen, setEditPendingId, setEditPendingMessage, lastUserMessage, imageParameters, videoParameters, audioParameters, handleImageParameterChange, handleVideoParameterChange, handleAudioParameterChange, messagesEndRef, messagesContainerRef, bottomContainerRef, bottomPadding, jumpToLatestLogs, showJumpToLatest, isStartingRobot, isWaitingForResponse, isNewMakinaThinking, hasMessageBeenSent, handleSendMessage, isLoadingLogs, isLoadingMore, collapsedSystemMessages, collapsedToolDetails, expandedToolGroups, toggleSystemMessageCollapse, toggleToolDetails, toggleToolGroup, steps, instancePlans, getCurrentStep, latestRequirementStatus, requirementBacklog, openEditBacklogModal, openEditModal, deleteStep, toggleStepStatus, cancelPlan, canEditOrDeleteStep, openEditPlanModal, assets, deleteAsset, isInstanceStarting, isInstanceRunning, runningUserLog, cancelWorkflow, isCancelling, pendingWork, removePending, sendNow, sendingId, handleScroll, shouldShowNewMakina, processedTimeline, lastProcessGroupId, isEmpty, allStepsCompleted, showFloatingPlanAppendix, showPinnedRunningBubble, showFloatingBacklog } = model
  if (model.historyFailure) {
    return (
      <RobotsConversation presentation="workspace" className={className} footer={null}>
        <div className="flex min-h-full flex-col items-center justify-center gap-3 p-4 text-center">
          <p role="alert" className="text-sm">{historyFailureMessages[model.historyFailure]}</p>
          {model.historyFailure !== 'denied' && (
            <Button type="button" variant="outline" size="sm" disabled={model.isRetryingHistory}
              onClick={() => void model.loadInstanceLogs()}>
              Retry loading conversation
            </Button>
          )}
        </div>
      </RobotsConversation>
    )
  }

  // A newer send must not inherit the activity indicator of an earlier turn.
  const latestUserActionIndex = processedTimeline.reduce((latest, item, index) =>
    item.type === 'log' && item.data.log_type === 'user_action' && item.data.details?.status !== 'queued'
      ? index : latest, -1)
  const liveProcessGroupId = (isInstanceRunning || isInstanceStarting)
    ? processedTimeline.find((item, index) =>
      item.type === 'process_group' && item.data.groupId === lastProcessGroupId
      && index > latestUserActionIndex && isProcessGroupLive(item.data))?.data.groupId
    : undefined
  const { phase, foundInstance } = model.turnStatus
  const centered = isEmpty && !props.assistantPane
  const ordinaryAsk = supportsWorkspaceShortcuts(model)
  const allowPlanGuidance = ordinaryAsk && !props.assistantPane && !isInstanceRunning && !isInstanceStarting &&
    !isWaitingForResponse && !isNewMakinaThinking && !['waiting', 'running', 'unknown', 'unconfirmed'].includes(phase ?? '')
  const actions = ordinaryAsk ? props.suggestedActions : undefined
  // Show loading skeleton when loading logs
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

  const history = (
        <div 
          className="w-full max-w-4xl mx-auto px-4 min-w-0"
        >
          {/* Spacer for sticky header and topbar blur effect */}
          {!props.assistantPane && <div className={cn("h-[calc(var(--topbar-height)+var(--workspace-header-height))] shrink-0", !hasTopHeaderSpace && "hidden lg:block")} aria-hidden="true" />}
          <div className={cn('space-y-6 pb-6', props.assistantPane ? 'pt-3 [&>:first-child]:px-8' : 'pt-6')}>
            {props.conversationContext}
            {props.assistantPane && isEmpty && <p className="text-xs text-muted-foreground">
              This Ask does not receive the page’s selection or filters. Include the item or date range you want to look up.
            </p>}
            {model.connector?.notice && <p role="status" className="rounded border p-3 text-sm">{model.connector.notice}</p>}
            {latestRequirementStatus?.stage === 'blocked' && (
              <RequirementStatusCard status={latestRequirementStatus} />
            )}
          
            {/* Loading indicator when fetching older logs */}
            {isLoadingMore && (
              <div className="flex justify-center py-2">
                <Loader className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            )}
          
        {(() => {
          if (shouldShowNewMakina) {
            return (
          // New Makina context - show user messages and thinking state
          <>
            {/* Show user message if one was sent */}
            {hasMessageBeenSent && lastUserMessage && (
              <ConversationUserMessage name={userProfile?.name} avatar={userProfile?.avatar_url}
                time={new Date().toLocaleTimeString()} isDarkMode={isDarkMode}>
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>
                  {lastUserMessage}
                </ReactMarkdown>
              </ConversationUserMessage>
            )}
            
          </>
            )
          } else {
            return (
            <>
            {/* Create unified timeline of logs and completed plans */}
            {(() => {
              if (processedTimeline.length === 0) {
                return null
              }
              

              return processedTimeline.map((item, index) => {
                let dateHeader = null;
                const currentDate = new Date(item.timestamp);
                const currentDateStr = currentDate.toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric'
                });
                
                const prevDateStr = index > 0 
                  ? new Date(processedTimeline[index - 1].timestamp).toLocaleDateString('en-US', {
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric'
                    })
                  : null;

                if (prevDateStr !== currentDateStr) {
                  dateHeader = (
                    <div key={`date-${currentDateStr}-${index}`} className="flex justify-center my-6">
                      <span className="text-xs font-medium text-muted-foreground/60 bg-muted/50 px-3 py-1 rounded-full uppercase tracking-wider">
                        {currentDateStr}
                      </span>
                    </div>
                  );
                }

                const timelineItemId = item.type === 'process_group' ? item.data.groupId
                  : item.type === 'log' ? getTimelineLogId(item.data) : item.data.id
                let content = null;

                if (item.type === 'process_group') {
                  const group = item.data
                  content = (
                    <ProcessGroupItem
                      key={group.groupId}
                      group={group}
                      isDarkMode={isDarkMode}
                      isExpanded={expandedToolGroups.has(group.groupId)}
                      isLive={group.groupId === liveProcessGroupId}
                      onToggleExpand={toggleToolGroup}
                      collapsedToolDetails={collapsedToolDetails}
                      onToggleToolDetails={toggleToolDetails}
                      isBrowserVisible={isBrowserVisible}
                      onEditPlan={openEditPlanModal}
                    />
                  )
                } else if (item.type === 'log') {
                  const log = item.data
                  const toolNameLower = (log.tool_name || log.toolName)?.toLowerCase()
                  const isStructuredOutput = toolNameLower === 'structured_output'
                  const isShowArtifact = toolNameLower === 'show_artifact'
                  const isStepCompleted = isStructuredOutput && log.message?.includes('event=step_completed')
                  
                  if (isStepCompleted) {
                    content = (
                      <StepCompletedItem
                        key={log.id}
                        log={log}
                        isDarkMode={isDarkMode}
                      />
                    )
                  } else if (isShowArtifact) {
                    if (log.log_type === 'tool_result') {
                      return null // Ignore tool_result since we already render the tool_call
                    }
                    content = (
                      <ArtifactShownItem
                        key={log.id}
                        log={log}
                        isDarkMode={isDarkMode}
                        isBrowserVisible={isBrowserVisible}
                      />
                    )
                  } else {
                    content = (
                      <MessageItem
                        key={timelineItemId}
                        log={log}
                        isDarkMode={isDarkMode}
                        collapsedSystemMessages={collapsedSystemMessages}
                        onToggleSystemMessageCollapse={toggleSystemMessageCollapse}
                        isBrowserVisible={isBrowserVisible}
                        onCancelWorkflow={cancelWorkflow}
                        isCancellingWorkflow={isCancelling}
                      />
                    )
                  }
                } else if (item.type === 'completed_plan') {
                  content = (
                    <CompletedPlanCard 
                      key={`plan-${item.data.id}`}
                      plan={item.data}
                      onEditPlan={openEditPlanModal}
                    />
                  )
                }

                if (!content) return null;

                return (
                  <React.Fragment key={`${item.type}-${timelineItemId}`}>
                    {dateHeader}
                    <div data-timeline-item-id={`${item.type}-${timelineItemId}`}>{content}</div>
                  </React.Fragment>
                );
              })
            })()}
          </>
            )
          }
        })()}

        {/* Use the fallback only until the current process owns its activity indicator. */}
        {(isWaitingForResponse || isNewMakinaThinking || phase === 'running') && !liveProcessGroupId && (
          <div className="w-full min-w-0 overflow-hidden">
            <div className="w-full min-w-[min(100%,450px)] overflow-hidden max-w-[calc(100%-80px)] lg:max-w-3xl">
              <div className="flex items-center gap-2 py-1 text-left text-xs text-muted-foreground">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-0" />
                <ThinkingIndicator />
              </div>
            </div>
          </div>
        )}
        <OriginalTurnNotice phase={phase} foundInstance={foundInstance} />
        {/* Extra padding to avoid floating step indicator overlap */}
        <div className="pb-2"></div>
        
        {/* Invisible element for auto-scroll */}
        <div ref={messagesEndRef} />
        </div>
        
        {/* Explicit spacer block for cross-browser compatibility to ensure scrollable space instead of padding-bottom */}
        <div 
          style={{ 
            height: centered ? 0 : `${bottomPadding}px`,
            minHeight: centered ? 0 : `${bottomPadding}px`
          }} 
          className="w-full shrink-0 pointer-events-none opacity-0" 
          aria-hidden="true" 
        >
          &nbsp;
        </div>
        </div>
  )
  const footer = <>
      <FloatingComposer contentRef={bottomContainerRef} pane={props.assistantPane} centered={centered}
        hasTopHeaderSpace={hasTopHeaderSpace} expanded={isStepIndicatorExpanded || isBacklogIndicatorExpanded}
        hasShortcuts={isEmpty && !!(props.suggestedActions?.length || props.guide?.entries.length)}>
        {props.assistantPane && <AssistantShortcuts actions={actions} guide={props.guide}
          compact={!isEmpty} disabled={isStartingRobot || creatingInstance} onPick={prompt => {
            if (isStartingRobot || creatingInstance) return
            if (!(textareaRef.current?.value ?? message)) setMessage(prompt)
            textareaRef.current?.focus()
          }} />}
        {!isEmpty && (
          // Preserve the measured composer height and scroll spacer when the button hides.
          <div
            className={cn("flex w-full shrink-0 justify-center", !showJumpToLatest && "invisible opacity-0 pointer-events-none")}
            aria-hidden={!showJumpToLatest}
          >
            <JumpToLatest visible={showJumpToLatest} onClick={jumpToLatestLogs} />

          </div>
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
        <MessageInput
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
          placeholder={activeRobotInstance ? (runningUserLog ? "Queued until the current command finishes..." : "How can I help you today?") : (isStartingRobot ? "Starting agent..." : "How can I help you today?")}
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
        {centered && !!actions?.length && (
          <div className="w-full animate-in fade-in duration-500 delay-300 mx-auto max-w-[800px] overflow-hidden">
            <EmptyStatePrompts
              actions={actions}
              disabled={isStartingRobot || creatingInstance || !!message}
              onSelectPrompt={(prompt) => {
                if (!(textareaRef.current?.value ?? message)) setMessage(prompt)
                textareaRef.current?.focus()
              }}
            />
          </div>
        )}
      </FloatingComposer>

      <MessageEditDialogs {...model} />
    </>
  return <><RobotsConversation presentation="workspace" className={className} listRef={messagesContainerRef} onScroll={handleScroll} footer={footer}>
    {history}
  </RobotsConversation>
    {props.assistantPane && props.startInstance && <NewInstanceButton start={props.startInstance} onCreatingChange={setCreatingInstance}
      disabled={isStartingRobot || isWaitingForResponse || isNewMakinaThinking || phase === 'running' || phase === 'unknown'}
      hasDraft={() => !!(textareaRef.current?.value ?? message).trim()} />}
  </>
}
